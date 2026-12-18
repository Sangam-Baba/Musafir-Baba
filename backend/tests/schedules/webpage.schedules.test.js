// Stage 9: scheduled publishing for WebPages. Plus a baseline of the existing
// webpage controller, so its behaviour is pinned down.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, makeStaff, startDb } from "./helpers/db.js";
import { WebPage } from "../../src/models/WebPage.js";
import { Visa } from "../../src/models/Visa.js";
import "../../src/models/Reviews.js"; // used by the public page lookup
import "../../src/models/Authors.js";
import { ContentVersion } from "../../src/models/ContentVersion.js";
import { AuditLog } from "../../src/models/AuditLog.js";
import { ScheduledAction } from "../../src/models/ScheduledAction.js";
import { cancelSchedule, createSchedule, saveAndSchedule } from "../../src/schedules/schedule.service.js";
import { restoreVersion } from "../../src/schedules/restore.service.js";
import { runScheduleTick } from "../../src/schedules/runner.js";
import { getWebPageBySlug, updateWebPage } from "../../src/controllers/webPage.controller.js";

const T0 = new Date("2027-01-10T04:30:00Z");
const min = (n) => new Date(T0.getTime() + n * 60_000);

let db;
let admin;
let scheduler;
const actor = (s) => ({ id: s._id, name: s.name, role: s.role, permissions: s.permissions, email: s.email });
const sched = (id) => ScheduledAction.findById(id).lean();
const reload = (id) => WebPage.findById(id).lean();
const json = (d) => JSON.parse(JSON.stringify(d));
let n = 0;
const make = (over = {}) => {
  n += 1;
  return WebPage.create({ title: `Page ${n}`, slug: `page-${n}`, content: "<p>x</p>", ...over });
};
const schedule = (doc, action, at, who = admin) => createSchedule({ module: "webpage", targetId: doc._id, action, runAt: at, actor: actor(who), now: T0 });
const content = (doc, data, at = min(10), who = admin) => saveAndSchedule({ module: "webpage", targetId: doc._id, data, runAt: at, actor: actor(who), now: T0 });
const opens = async (doc) => {
  const r = fakeRes();
  await getWebPageBySlug({ query: { slug: doc.fullSlug } }, r);
  return r.statusCode === 200;
};
// What the edit form sends: the whole page.
const formOf = async (doc) => json(await reload(doc._id));

before(async () => {
  db = await startDb();
  await ScheduledAction.init();
  await WebPage.init();
});
after(async () => db.stop());
beforeEach(async () => {
  await clearDb();
  admin = await makeStaff({ role: "admin" });
  scheduler = await makeStaff({ permissions: ["scheduling"] });
});

describe("WebPages: existing behaviour (baseline)", () => {
  test("new pages default to published; fullSlug follows the parent", async () => {
    const parent = await make({ slug: "travel" });
    const child = await make({ slug: "goa", parent: parent._id });
    assert.equal(parent.status, "published");
    assert.equal(child.fullSlug, "travel/goa");
    assert.equal(child.canonicalUrl, "/travel/goa");
  });

  test("edit form (whole page) with a new slug rebuilds child URLs", async () => {
    const parent = await make({ slug: "travel" });
    const child = await make({ slug: "goa", parent: parent._id });
    const r = fakeRes();
    await updateWebPage({ params: { id: String(parent._id) }, body: { ...(await formOf(parent)), slug: "trips" } }, r);
    assert.equal(r.statusCode, 200);
    assert.equal((await reload(child._id)).fullSlug, "trips/goa");
  });

  test("an update without the slug fails today (existing code needs it)", async () => {
    const p = await make();
    const r = fakeRes();
    await updateWebPage({ params: { id: String(p._id) }, body: { status: "draft" } }, r);
    assert.equal(r.statusCode, 500);
    assert.equal((await reload(p._id)).status, "published");
  });

  test("only published pages open", async () => {
    const p = await make({ status: "draft" });
    assert.equal(await opens(p), false);
    assert.equal(await opens(await make()), true);
  });
});

describe("WebPages: scheduled publish / unpublish", () => {
  test("publishes a draft, unpublishes later; only status changes; logged", async () => {
    const parent = await make({ slug: "travel" });
    const p = await make({ slug: "goa", parent: parent._id, status: "draft", canonicalUrl: "https://example.com/custom" });
    const on = await schedule(p, "publish", min(10));
    const off = await schedule(p, "unpublish", min(60));
    assert.equal(on.state, "pending", "no approval step");

    await runScheduleTick({ now: min(10) });
    let live = await reload(p._id);
    assert.equal(live.status, "published");
    assert.equal(live.fullSlug, "travel/goa");
    assert.equal(live.canonicalUrl, "https://example.com/custom");
    assert.equal(await opens(live), true);

    await runScheduleTick({ now: min(60) });
    live = await reload(p._id);
    assert.equal(live.status, "draft");
    assert.equal(live.fullSlug, "travel/goa");
    assert.equal(await opens(live), false);
    assert.equal((await sched(off._id)).state, "done");

    await new Promise((r) => setTimeout(r, 150));
    const logs = await AuditLog.find({ entityId: p._id, actionType: "STATUS_CHANGE" }).lean();
    assert.equal(logs.length, 2);
    assert.equal(logs[0].moduleName, "WebPage");
  });

  test("published by hand before the time: cancels itself", async () => {
    const p = await make({ status: "draft" });
    const on = await schedule(p, "publish", min(10));
    await updateWebPage({ params: { id: String(p._id) }, body: { ...(await formOf(p)), status: "published" } }, fakeRes());
    await runScheduleTick({ now: min(10) });
    const s = await sched(on._id);
    assert.equal(s.state, "cancelled");
    assert.match(s.reason, /published by hand/);
  });

  test("cancelling leaves the page as it is", async () => {
    const p = await make();
    const off = await schedule(p, "unpublish", min(10));
    await cancelSchedule({ id: off._id, actor: actor(admin), now: T0 });
    await runScheduleTick({ now: min(10) });
    assert.equal((await reload(p._id)).status, "published");
  });

  test("staff with Scheduling can schedule; without it they can't", async () => {
    const p = await make({ status: "draft" });
    assert.equal((await schedule(p, "publish", min(10), scheduler)).state, "pending");
    const plain = await makeStaff({ permissions: ["webpage"] });
    const p2 = await make({ status: "draft" });
    await assert.rejects(schedule(p2, "publish", min(10), plain), (e) => e.status === 403);
  });

  test("unpublishing a parent warns its live children stay live (never blocks)", async () => {
    const parent = await make({ slug: "travel", isParent: true });
    await make({ slug: "goa", parent: parent._id, title: "Goa" });
    await make({ slug: "kerala", parent: parent._id, title: "Kerala", status: "draft" });
    const off = await schedule(parent, "unpublish", min(10));
    assert.equal(off.state, "pending");
    assert.equal(off.warnings.length, 1);
    assert.match(off.warnings[0], /\(Goa\) stay live/);
  });
});

describe("WebPages: scheduled content changes", () => {
  test("changed fields only; status and URL untouched; saved copy; restore", async () => {
    const parent = await make({ slug: "travel" });
    const p = await make({ slug: "goa", parent: parent._id, excerpt: "old" });
    const form = { ...(await formOf(p)), excerpt: "new", status: "draft" };
    const { update } = await content(p, form, min(10), scheduler);
    assert.deepEqual(update.changedFields, ["excerpt"]);

    await runScheduleTick({ now: min(10) });
    const live = await reload(p._id);
    assert.equal(live.excerpt, "new");
    assert.equal(live.status, "published");
    assert.equal(live.fullSlug, "travel/goa");
    assert.equal(live.canonicalUrl, "/travel/goa");

    const [copy] = await ContentVersion.find({ module: "webpage", targetId: p._id }).lean();
    await restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) });
    const restored = await reload(p._id);
    assert.equal(restored.excerpt, "old");
    assert.equal(restored.fullSlug, "travel/goa");
  });

  test("a slug change rebuilds this page's and its children's URLs, like the edit form", async () => {
    const parent = await make({ slug: "travel" });
    const child = await make({ slug: "goa", parent: parent._id });
    await content(parent, { ...(await formOf(parent)), slug: "Trips" });
    await runScheduleTick({ now: min(10) });
    const live = await reload(parent._id);
    assert.equal(live.slug, "trips");
    assert.equal(live.fullSlug, "trips");
    assert.equal(live.canonicalUrl, "/trips");
    assert.equal((await reload(child._id)).fullSlug, "trips/goa");
  });

  test("moving under a Visa page gives a visa/… address", async () => {
    const visa = await Visa.create({ title: "Thailand", slug: "thailand", country: "Thailand" });
    const p = await make({ slug: "fees" });
    await content(p, { parent: String(visa._id), parentModel: "Visa" });
    await runScheduleTick({ now: min(10) });
    assert.equal((await reload(p._id)).fullSlug, "visa/thailand/fees");
  });

  test("refused when scheduling: an address already in use, or a page under itself", async () => {
    await make({ slug: "taken" });
    const p = await make({ slug: "mine" });
    await assert.rejects(content(p, { slug: "taken" }), /already uses the address \/taken/);

    const child = await make({ slug: "kid", parent: p._id });
    await assert.rejects(content(p, { parent: String(child._id), parentModel: "WebPage" }), /under itself or one of its own child pages/);
    await assert.rejects(content(p, { parent: String(p._id), parentModel: "WebPage" }), /under itself/);
  });
});
