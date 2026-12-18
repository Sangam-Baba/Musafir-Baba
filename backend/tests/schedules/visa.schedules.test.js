// Stage 10: scheduled Activate / Deactivate and content changes for Visa.
// Plus a baseline of the existing visa controller, so its behaviour is pinned down.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, makeStaff, startDb } from "./helpers/db.js";
import { Visa } from "../../src/models/Visa.js";
import { WebPage } from "../../src/models/WebPage.js";
import "../../src/models/Reviews.js"; // used by the public page lookup
import "../../src/models/Authors.js";
import "../../src/models/VisaRejectionReason.js";
import "../../src/models/VisaExpertTip.js";
import { ContentVersion } from "../../src/models/ContentVersion.js";
import { AuditLog } from "../../src/models/AuditLog.js";
import { ScheduledAction } from "../../src/models/ScheduledAction.js";
import { cancelSchedule, createSchedule, saveAndSchedule } from "../../src/schedules/schedule.service.js";
import { restoreVersion } from "../../src/schedules/restore.service.js";
import { runScheduleTick } from "../../src/schedules/runner.js";
import { getVisaBySlug, updateVisa } from "../../src/controllers/visa.controller.js";

const T0 = new Date("2027-01-10T04:30:00Z");
const min = (n) => new Date(T0.getTime() + n * 60_000);

let db;
let admin;
let scheduler;
const actor = (s) => ({ id: s._id, name: s.name, role: s.role, permissions: s.permissions, email: s.email });
const sched = (id) => ScheduledAction.findById(id).lean();
const reload = (id) => Visa.findById(id).lean();
const json = (d) => JSON.parse(JSON.stringify(d));
let n = 0;
const make = (over = {}) => {
  n += 1;
  return Visa.create({ title: `Visa ${n}`, slug: `visa-${n}`, country: `Country ${n}`, ...over });
};
const schedule = (doc, action, at, who = admin) => createSchedule({ module: "visa", targetId: doc._id, action, runAt: at, actor: actor(who), now: T0 });
const content = (doc, data, at = min(10), who = admin) => saveAndSchedule({ module: "visa", targetId: doc._id, data, runAt: at, actor: actor(who), now: T0 });
const opens = async (doc) => {
  const r = fakeRes();
  await getVisaBySlug({ params: { slug: doc.slug }, query: {} }, r);
  return r.statusCode === 200;
};

before(async () => {
  db = await startDb();
  await ScheduledAction.init();
  await Visa.init();
});
after(async () => db.stop());
beforeEach(async () => {
  await clearDb();
  admin = await makeStaff({ role: "admin" });
  scheduler = await makeStaff({ permissions: ["scheduling"] });
});

describe("Visa: existing behaviour (baseline)", () => {
  test("new visas are active; only active ones open; edit resets an unchanged canonical", async () => {
    const v = await make({ canonicalUrl: "https://example.com/custom" });
    assert.equal(v.isActive, true);
    assert.equal(await opens(v), true);
    const r = fakeRes();
    await updateVisa({ params: { id: String(v._id) }, body: { isActive: false } }, r);
    assert.equal(r.statusCode, 200);
    const live = await reload(v._id);
    assert.equal(live.isActive, false);
    assert.equal(live.canonicalUrl, `/visa/${v.slug}`, "existing edit resets the canonical URL");
    assert.equal(await opens(live), false);
  });
});

describe("Visa: scheduled activate / deactivate", () => {
  test("activates an inactive visa, deactivates later; only isActive changes; Activate wording; logged", async () => {
    const v = await make({ isActive: false, canonicalUrl: "https://example.com/custom" });
    const on = await schedule(v, "publish", min(10));
    const off = await schedule(v, "unpublish", min(60));
    assert.match(on.history[0].note, /^Activate at/);
    assert.match(off.history[0].note, /^Deactivate at/);
    assert.equal(on.state, "pending", "no approval step");

    await runScheduleTick({ now: min(10) });
    let live = await reload(v._id);
    assert.equal(live.isActive, true);
    assert.equal(live.canonicalUrl, "https://example.com/custom", "canonical URL left alone");
    assert.equal(await opens(live), true);
    assert.match((await sched(on._id)).history.at(-1).note, /^Activated\./);

    await runScheduleTick({ now: min(60) });
    live = await reload(v._id);
    assert.equal(live.isActive, false);
    assert.equal(live.slug, v.slug);
    assert.equal(await opens(live), false);
    assert.match((await sched(off._id)).history.at(-1).note, /^Deactivated/);

    await new Promise((r) => setTimeout(r, 150));
    const logs = await AuditLog.find({ entityId: v._id, actionType: "STATUS_CHANGE" }).lean();
    assert.equal(logs.length, 2);
    assert.equal(logs[0].moduleName, "Visa");
  });

  test("already active: nothing to activate", async () => {
    await assert.rejects(schedule(await make(), "publish", min(10)), /already active/);
  });

  test("activated by hand before the time: cancels itself", async () => {
    const v = await make({ isActive: false });
    const on = await schedule(v, "publish", min(10));
    await updateVisa({ params: { id: String(v._id) }, body: { isActive: true } }, fakeRes());
    await runScheduleTick({ now: min(10) });
    const s = await sched(on._id);
    assert.equal(s.state, "cancelled");
    assert.match(s.reason, /activated by hand/);
  });

  test("cancelling leaves the visa as it is", async () => {
    const v = await make();
    const off = await schedule(v, "unpublish", min(10));
    await cancelSchedule({ id: off._id, actor: actor(admin), now: T0 });
    await runScheduleTick({ now: min(10) });
    assert.equal((await reload(v._id)).isActive, true);
  });

  test("staff with Scheduling can schedule; without it they can't", async () => {
    assert.equal((await schedule(await make({ isActive: false }), "publish", min(10), scheduler)).state, "pending");
    const plain = await makeStaff({ permissions: ["visa"] });
    await assert.rejects(schedule(await make({ isActive: false }), "publish", min(10), plain), (e) => e.status === 403);
  });

  test("deactivating warns about list cards and live pages under it (never blocks)", async () => {
    const v = await make({ slug: "thailand" });
    await WebPage.create({ title: "Fees", slug: "fees", content: "x", parent: v._id, parentModel: "Visa" });
    await WebPage.create({ title: "Old", slug: "old", content: "x", parent: v._id, parentModel: "Visa", status: "draft" });
    const off = await schedule(v, "unpublish", min(10));
    assert.equal(off.state, "pending");
    assert.equal(off.warnings.length, 2);
    assert.match(off.warnings[0], /still show inactive visas/);
    assert.match(off.warnings[1], /\/visa\/thailand\/ \(Fees\) stay live/);
  });
});

describe("Visa: scheduled content changes", () => {
  test("changed fields only; isActive never written; saved copy; restore", async () => {
    const v = await make({ excerpt: "old", visas: [{ title: "Tourist", governmentFee: 100 }] });
    const form = { ...json(await reload(v._id)), excerpt: "new", isActive: false };
    form.visas[0].governmentFee = 250;
    const { update } = await content(v, form, min(10), scheduler);
    assert.deepEqual(update.changedFields.sort(), ["excerpt", "visas"]);

    await runScheduleTick({ now: min(10) });
    const live = await reload(v._id);
    assert.equal(live.excerpt, "new");
    assert.equal(live.visas[0].governmentFee, 250);
    assert.equal(live.isActive, true);
    assert.equal(live.slug, v.slug);

    const [copy] = await ContentVersion.find({ module: "visa", targetId: v._id }).lean();
    await restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) });
    const restored = await reload(v._id);
    assert.equal(restored.excerpt, "old");
    assert.equal(restored.visas[0].governmentFee, 100);
    assert.equal(restored.isActive, true);
  });

  test("an empty author is saved as none, like the edit form", async () => {
    const v = await make();
    await content(v, { author: "", excerpt: "x" });
    await runScheduleTick({ now: min(10) });
    const live = await reload(v._id);
    assert.equal(live.excerpt, "x");
    assert.equal(live.author ?? null, null);
  });

  test("a slug already used by another visa is refused; a free one applies like the edit form", async () => {
    const a = await make();
    const b = await make();
    const c = await make();
    await assert.rejects(content(b, { slug: a.slug }), /already uses the slug/);
    await content(b, { slug: "New Slug" });
    await runScheduleTick({ now: min(10) });
    // The existing edit, for comparison (it stores the slug as sent).
    await updateVisa({ params: { id: String(c._id) }, body: { slug: "Other Slug" } }, fakeRes());
    const byHand = await reload(c._id);
    assert.equal(byHand.slug, "Other Slug");
    assert.equal(byHand.canonicalUrl, "/visa/other-slug");

    const live = await reload(b._id);
    assert.equal(live.slug, "New Slug");
    assert.equal(live.canonicalUrl, "/visa/new-slug");
  });
});
