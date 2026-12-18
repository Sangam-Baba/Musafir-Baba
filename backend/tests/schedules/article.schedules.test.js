// Stage 8: scheduled publishing for Blogs and News. Plus a baseline of the
// existing blog/news controllers, so their behaviour is pinned down.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, makeStaff, startDb } from "./helpers/db.js";
import { Blog } from "../../src/models/Blog.js";
import { News } from "../../src/models/News.js";
import { ContentVersion } from "../../src/models/ContentVersion.js";
import { AuditLog } from "../../src/models/AuditLog.js";
import { ScheduledAction } from "../../src/models/ScheduledAction.js";
import { cancelSchedule, createSchedule, saveAndSchedule } from "../../src/schedules/schedule.service.js";
import { restoreVersion } from "../../src/schedules/restore.service.js";
import { runScheduleTick } from "../../src/schedules/runner.js";
import { blogAdapter } from "../../src/schedules/adapters/article.adapter.js";
import { blogView, getBlogBySlug, updateBlog } from "../../src/controllers/bolg.controller.js";
import { NewsView, getNewsBySlug, updateNews } from "../../src/controllers/news.controller.js";

const T0 = new Date("2027-01-10T04:30:00Z");
const min = (n) => new Date(T0.getTime() + n * 60_000);

let db;
let admin;
let scheduler;
const actor = (s) => ({ id: s._id, name: s.name, role: s.role, permissions: s.permissions, email: s.email });
const sched = (id) => ScheduledAction.findById(id).lean();
const json = (d) => JSON.parse(JSON.stringify(d));
let n = 0;

const SECTIONS = [
  { module: "blog", Model: Blog, label: "Blog", prefix: "/blog/", update: updateBlog, view: blogView, bySlug: getBlogBySlug, perm: "blogs" },
  { module: "news", Model: News, label: "News", prefix: "/news/", update: updateNews, view: NewsView, bySlug: getNewsBySlug, perm: "news" },
];

before(async () => {
  db = await startDb();
  await ScheduledAction.init();
  await Blog.init();
  await News.init();
});
after(async () => db.stop());
beforeEach(async () => {
  await clearDb();
  admin = await makeStaff({ role: "admin" });
  scheduler = await makeStaff({ permissions: ["scheduling"] });
});

for (const S of SECTIONS) {
  const make = (over = {}) => {
    n += 1;
    return S.Model.create({ title: `Item ${n}`, slug: `item-${n}`, content: "<p>body</p>", ...over });
  };
  const reload = (id) => S.Model.findById(id).lean();
  const schedule = (doc, action, at, who = admin) => createSchedule({ module: S.module, targetId: doc._id, action, runAt: at, actor: actor(who), now: T0 });
  const opens = async (doc) => {
    const r = fakeRes();
    await S.bySlug({ params: { slug: doc.slug }, query: {} }, r);
    return r.statusCode === 200;
  };

  describe(`${S.label}: existing behaviour (baseline)`, () => {
    test("only published opens; edit rewrites canonical to the default; a page view does too", async () => {
      const d = await make({ status: "draft", canonicalUrl: "https://example.com/custom" });
      assert.equal(await opens(d), false);
      await S.update({ params: { id: String(d._id) }, body: { status: "published" } }, fakeRes());
      const live = await reload(d._id);
      assert.equal(live.status, "published");
      assert.equal(live.canonicalUrl, `${S.prefix}${d.slug}`, "existing edit resets the canonical URL");
      assert.equal(await opens(live), true);

      await S.Model.updateOne({ _id: d._id }, { canonicalUrl: "https://example.com/custom" });
      await S.view({ params: { id: String(d._id) } }, fakeRes());
      const viewed = await reload(d._id);
      assert.equal(viewed.views, 1);
      assert.equal(viewed.canonicalUrl, `${S.prefix}${d.slug}`, "existing view counter resets it too");
    });
  });

  describe(`${S.label}: scheduled publish / unpublish`, () => {
    test("publishes a draft at its time, unpublishes to draft later; only status changes; logged", async () => {
      const d = await make({ status: "draft", canonicalUrl: "https://example.com/custom", views: 7 });
      const on = await schedule(d, "publish", min(10));
      const off = await schedule(d, "unpublish", min(60));
      assert.equal(on.state, "pending", "no approval step");

      await runScheduleTick({ now: min(9) });
      assert.equal((await reload(d._id)).status, "draft");
      await runScheduleTick({ now: min(10) });
      let live = await reload(d._id);
      assert.equal(live.status, "published");
      assert.equal(live.canonicalUrl, "https://example.com/custom", "publish leaves the canonical URL alone");
      assert.equal(live.views, 7);
      assert.equal(await opens(live), true);
      assert.equal((await sched(on._id)).state, "done");

      await runScheduleTick({ now: min(60) });
      live = await reload(d._id);
      assert.equal(live.status, "draft");
      assert.equal(live.slug, d.slug);
      assert.equal(live.canonicalUrl, "https://example.com/custom");
      assert.equal(await opens(live), false);
      assert.equal((await sched(off._id)).state, "done");

      await new Promise((r) => setTimeout(r, 150));
      const logs = await AuditLog.find({ entityId: d._id, actionType: "STATUS_CHANGE" }).lean();
      assert.equal(logs.length, 2);
      assert.equal(logs[0].moduleName, S.label);
    });

    test("an archived item can be scheduled to publish", async () => {
      const d = await make({ status: "archived" });
      await schedule(d, "publish", min(10));
      await runScheduleTick({ now: min(10) });
      assert.equal((await reload(d._id)).status, "published");
    });

    test("published by hand before the time: cancels itself", async () => {
      const d = await make({ status: "draft" });
      const on = await schedule(d, "publish", min(10));
      await S.update({ params: { id: String(d._id) }, body: { status: "published" } }, fakeRes());
      await runScheduleTick({ now: min(10) });
      const s = await sched(on._id);
      assert.equal(s.state, "cancelled");
      assert.match(s.reason, /published by hand/);
    });

    test("status changed by hand (draft → archived): cancels, item untouched", async () => {
      const d = await make({ status: "draft" });
      const on = await schedule(d, "publish", min(10));
      await S.update({ params: { id: String(d._id) }, body: { status: "archived" } }, fakeRes());
      await runScheduleTick({ now: min(10) });
      assert.equal((await sched(on._id)).state, "cancelled");
      assert.equal((await reload(d._id)).status, "archived");
    });

    test("cancelling leaves the item as it is", async () => {
      const d = await make({ status: "published" });
      const off = await schedule(d, "unpublish", min(10));
      await cancelSchedule({ id: off._id, actor: actor(admin), now: T0 });
      await runScheduleTick({ now: min(10) });
      assert.equal((await reload(d._id)).status, "published");
    });

    test("staff with Scheduling can schedule; without it they can't", async () => {
      const d = await make({ status: "draft" });
      assert.equal((await schedule(d, "publish", min(10), scheduler)).state, "pending");
      const plain = await makeStaff({ permissions: [S.perm] });
      const d2 = await make({ status: "draft" });
      await assert.rejects(schedule(d2, "publish", min(10), plain), (e) => e.status === 403);
    });

    test("unpublish warns that list pages still show it (never blocks)", async () => {
      const d = await make({ status: "published" });
      const off = await schedule(d, "unpublish", min(10));
      assert.equal(off.state, "pending");
      assert.equal(off.warnings.length, 1);
      assert.match(off.warnings[0], /still show/);
    });
  });

  describe(`${S.label}: scheduled content changes`, () => {
    test("changed fields only; status and counters never written; saved copy; restore", async () => {
      const d = await make({ status: "published", excerpt: "old", views: 3, likes: 2 });
      const form = { ...json(await reload(d._id)), excerpt: "new", status: "draft", views: 0, likes: 0 };
      const { update } = await saveAndSchedule({ module: S.module, targetId: d._id, data: form, runAt: min(10), actor: actor(scheduler), now: T0 });
      assert.deepEqual(update.changedFields, ["excerpt"]);

      // Readers keep viewing in the meantime.
      await S.view({ params: { id: String(d._id) } }, fakeRes());
      await runScheduleTick({ now: min(10) });
      const live = await reload(d._id);
      assert.equal(live.excerpt, "new");
      assert.equal(live.status, "published");
      assert.equal(live.views, 4);
      assert.equal(live.likes, 2);
      assert.equal(live.slug, d.slug);

      const [copy] = await ContentVersion.find({ module: S.module, targetId: d._id }).lean();
      await restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) });
      const restored = await reload(d._id);
      assert.equal(restored.excerpt, "old");
      assert.equal(restored.views, 4, "restore never rolls back counters");
      assert.equal(restored.status, "published");
    });

    test("a new slug already used by another item is refused when scheduling", async () => {
      const a = await make();
      const b = await make();
      await assert.rejects(
        saveAndSchedule({ module: S.module, targetId: b._id, data: { slug: a.slug }, runAt: min(10), actor: actor(admin), now: T0 }),
        /already uses the slug/
      );
    });

    test("a slug change applies like the edit form (slugified, canonical follows)", async () => {
      const d = await make({ status: "published" });
      await saveAndSchedule({ module: S.module, targetId: d._id, data: { slug: "Brand New Slug" }, runAt: min(10), actor: actor(admin), now: T0 });
      await runScheduleTick({ now: min(10) });
      const live = await reload(d._id);
      assert.equal(live.slug, "brand-new-slug");
      assert.equal(live.canonicalUrl, `${S.prefix}brand-new-slug`);
    });
  });
}

describe("restore and page views", () => {
  test("a page view between reading and writing doesn't block a restore", async () => {
    const d = await Blog.create({ title: "Race", slug: "race", content: "x", excerpt: "old" });
    const before = await Blog.findById(d._id).lean();
    await new Promise((r) => setTimeout(r, 5));
    await blogView({ params: { id: String(d._id) } }, fakeRes()); // bumps updatedAt
    const after = await blogAdapter.restoreContent({ targetId: d._id, changes: { excerpt: "back" }, expectUpdatedAt: before.updatedAt, before });
    assert.equal(after.excerpt, "back");
    assert.equal(after.views, 1);
  });

  test("a real edit in between still blocks it", async () => {
    const d = await Blog.create({ title: "Race 2", slug: "race-2", content: "x", excerpt: "old" });
    const before = await Blog.findById(d._id).lean();
    await new Promise((r) => setTimeout(r, 5));
    await updateBlog({ params: { id: String(d._id) }, body: { excerpt: "someone else" } }, fakeRes());
    const after = await blogAdapter.restoreContent({ targetId: d._id, changes: { excerpt: "back" }, expectUpdatedAt: before.updatedAt, before });
    assert.equal(after, null);
    assert.equal((await Blog.findById(d._id).lean()).excerpt, "someone else");
  });
});
