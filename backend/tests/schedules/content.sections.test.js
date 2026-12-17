// Stage 7: scheduled content changes for Destinations, Category and
// Destinations Meta; scheduled creation of Destinations Meta pages. Plus a
// baseline of the existing Destinations Meta controller.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, makeStaff, startDb } from "./helpers/db.js";
import { Destination } from "../../src/models/Destination.js";
import { Category } from "../../src/models/Category.js";
import { DestinationSeo } from "../../src/models/Destination-Seo.js";
import { ContentVersion } from "../../src/models/ContentVersion.js";
import { AuditLog } from "../../src/models/AuditLog.js";
import { ScheduledAction } from "../../src/models/ScheduledAction.js";
import { cancelSchedule, createLater, createSchedule, rescheduleSchedule, saveAndSchedule } from "../../src/schedules/schedule.service.js";
import { restoreVersion } from "../../src/schedules/restore.service.js";
import { runScheduleTick } from "../../src/schedules/runner.js";
import { createDestinationSeo, getDestinationSeo, updateDestinationSeo } from "../../src/controllers/destinationSeo.controller.js";

const T0 = new Date("2027-01-10T04:30:00Z");
const min = (n) => new Date(T0.getTime() + n * 60_000);

let db;
let admin;
let scheduler;
const actor = (s) => ({ id: s._id, name: s.name, role: s.role, permissions: s.permissions, email: s.email });
const sched = (id) => ScheduledAction.findById(id).lean();
const json = (d) => JSON.parse(JSON.stringify(d));
let n = 0;
const dest = (over = {}) => {
  n += 1;
  return Destination.create({ name: `Dest ${n}`, country: "India", state: `State ${n}`, ...over });
};
const cat = (over = {}) => {
  n += 1;
  return Category.create({ name: `Cat ${n}`, slug: `cat-${n}`, ...over });
};
const seoData = (d, c, over = {}) => ({ destinationId: String(d._id), categoryId: String(c._id), metaTitle: "Meta", metaDescription: "Desc", ...over });

before(async () => {
  db = await startDb();
  await ScheduledAction.init();
});
after(async () => db.stop());
beforeEach(async () => {
  await clearDb();
  admin = await makeStaff({ role: "admin" });
  scheduler = await makeStaff({ permissions: ["scheduling"] });
});

describe("Destinations Meta (existing behaviour)", () => {
  test("create needs the four fields; update writes as sent; public read by category + destination", async () => {
    const d = await dest({ state: "goa" });
    // (a category's slug is rebuilt from its name when saved)
    const c = await cat({ name: "Beach", slug: "beach" });
    let r = fakeRes();
    await createDestinationSeo({ body: { destinationId: d._id } }, r);
    assert.equal(r.statusCode, 400);

    r = fakeRes();
    await createDestinationSeo({ body: seoData(d, c) }, r);
    assert.equal(r.statusCode, 201);
    const id = r.body.data._id;

    await updateDestinationSeo({ params: { id }, body: { excerpt: "new" } }, fakeRes());
    r = fakeRes();
    await getDestinationSeo({ params: { category_slug: "beach", destination_slug: "goa" } }, r);
    assert.equal(r.body.data.excerpt, "new");
  });
});

describe("content changes: destinations", () => {
  test("changed fields only, saved copy, status untouched; restore", async () => {
    const d = await dest({ description: "old", status: "published" });
    const form = { ...json(await Destination.findById(d._id).lean()), description: "new", status: "draft" };
    const { update } = await saveAndSchedule({ module: "destination", targetId: d._id, data: form, runAt: min(10), actor: actor(scheduler), now: T0 });
    assert.deepEqual(update.changedFields, ["description"], "status is never part of a content change");
    assert.equal(update.state, "pending", "no approval step");
    await runScheduleTick({ now: min(10) });
    const live = await Destination.findById(d._id).lean();
    assert.equal(live.description, "new");
    assert.equal(live.status, "published");
    assert.equal(live.slug, d.slug);

    const [copy] = await ContentVersion.find({ module: "destination", targetId: d._id }).lean();
    await restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) });
    assert.equal((await Destination.findById(d._id).lean()).description, "old");
  });

  test("a parent change follows the existing parent rules (refused when scheduling)", async () => {
    const parent = await dest();
    const child = await dest({ parent: parent._id });
    // A destination with sub-destinations can't become one.
    const other = await dest();
    await assert.rejects(
      saveAndSchedule({ module: "destination", targetId: parent._id, data: { parent: String(other._id) }, runAt: min(10), actor: actor(admin), now: T0 }),
      /has sub-destinations/
    );
    // A sub-destination can't be a parent.
    await assert.rejects(
      saveAndSchedule({ module: "destination", targetId: other._id, data: { parent: String(child._id) }, runAt: min(10), actor: actor(admin), now: T0 }),
      /top-level/
    );
    // A valid one is accepted and applied.
    const { update } = await saveAndSchedule({ module: "destination", targetId: other._id, data: { parent: String(parent._id) }, runAt: min(10), actor: actor(admin), now: T0 });
    await runScheduleTick({ now: min(10) });
    assert.equal((await sched(update._id)).state, "done");
    assert.equal(String((await Destination.findById(other._id).lean()).parent), String(parent._id));
  });

  test("a parent change that became invalid by run time fails and changes nothing", async () => {
    const parent = await dest();
    const other = await dest();
    const { update } = await saveAndSchedule({ module: "destination", targetId: other._id, data: { parent: String(parent._id) }, runAt: min(10), actor: actor(admin), now: T0 });
    // Meanwhile the chosen parent becomes a sub-destination itself.
    const top = await dest();
    await Destination.updateOne({ _id: parent._id }, { parent: top._id });
    await runScheduleTick({ now: min(10) });
    const s = await sched(update._id);
    assert.notEqual(s.state, "done");
    assert.match(s.lastError, /top-level/);
    assert.equal((await Destination.findById(other._id).lean()).parent, null);
    assert.equal(await ContentVersion.countDocuments({ targetId: other._id }), 0, "no copy left behind");
  });
});

describe("content changes: category", () => {
  test("changed fields only, isActive untouched; restore", async () => {
    const c = await cat({ description: "old", isActive: true });
    const form = { ...json(await Category.findById(c._id).lean()), description: "new", isActive: false };
    const { update } = await saveAndSchedule({ module: "category", targetId: c._id, data: form, runAt: min(10), actor: actor(admin), now: T0 });
    assert.deepEqual(update.changedFields, ["description"]);
    await runScheduleTick({ now: min(10) });
    const live = await Category.findById(c._id).lean();
    assert.equal(live.description, "new");
    assert.equal(live.isActive, true);
    const [copy] = await ContentVersion.find({ module: "category", targetId: c._id }).lean();
    await restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) });
    assert.equal((await Category.findById(c._id).lean()).description, "old");
  });
});

describe("Destinations Meta: content changes", () => {
  test("changed fields only, titled “Category · Destination”; restore", async () => {
    const d = await dest({ name: "Goa" });
    const c = await cat({ name: "Beach" });
    const seo = await DestinationSeo.create(seoData(d, c, { excerpt: "old" }));
    const form = { ...json(seo.toObject()), excerpt: "new" };
    const { update } = await saveAndSchedule({ module: "destination-seo", targetId: seo._id, data: form, runAt: min(10), actor: actor(admin), now: T0 });
    assert.deepEqual(update.changedFields, ["excerpt"]);
    assert.equal(update.targetTitle, "Beach · Goa");
    await runScheduleTick({ now: min(10) });
    assert.equal((await DestinationSeo.findById(seo._id).lean()).excerpt, "new");
    const [copy] = await ContentVersion.find({ module: "destination-seo", targetId: seo._id }).lean();
    await restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) });
    assert.equal((await DestinationSeo.findById(seo._id).lean()).excerpt, "old");
  });

  test("no publish / unpublish for Destinations Meta", async () => {
    const seo = await DestinationSeo.create(seoData(await dest(), await cat()));
    await assert.rejects(createSchedule({ module: "destination-seo", targetId: seo._id, action: "unpublish", runAt: min(10), actor: actor(admin), now: T0 }), /no draft\/published status/);
    const r = await saveAndSchedule({ module: "destination-seo", targetId: seo._id, data: { excerpt: "x" }, runAt: min(10), unpublishAt: min(20), publishToo: true, actor: actor(admin), now: T0 });
    assert.equal(r.publish, null);
    assert.equal(r.unpublish, null);
  });
});

describe("Destinations Meta: scheduled creation", () => {
  test("creates the page at its time with the reserved id; logged", async () => {
    const d = await dest({ name: "Goa" });
    const c = await cat({ name: "Beach" });
    const s = await createLater({ module: "destination-seo", data: seoData(d, c, { excerpt: "hello" }), runAt: min(10), actor: actor(scheduler), now: T0 });
    assert.equal(s.action, "create");
    assert.equal(s.targetTitle, "Beach · Goa");
    assert.equal(s.state, "pending");

    await runScheduleTick({ now: min(9) });
    assert.equal(await DestinationSeo.countDocuments(), 0);
    await runScheduleTick({ now: min(10) });
    const page = await DestinationSeo.findById(s.targetId).lean();
    assert.equal(page.excerpt, "hello");
    assert.equal((await sched(s._id)).state, "done");

    await new Promise((r) => setTimeout(r, 150));
    const log = await AuditLog.findOne({ entityId: s.targetId, actionType: "CREATE" }).lean();
    assert.match(log.description, /Created by schedule: Beach · Goa/);
  });

  test("refused when missing fields or a page already exists", async () => {
    const d = await dest();
    const c = await cat();
    await assert.rejects(createLater({ module: "destination-seo", data: { destinationId: String(d._id) }, runAt: min(10), actor: actor(admin), now: T0 }), /required/);
    await DestinationSeo.create(seoData(d, c));
    await assert.rejects(createLater({ module: "destination-seo", data: seoData(d, c), runAt: min(10), actor: actor(admin), now: T0 }), /already exists/);
  });

  test("a page for the same destination + category created meanwhile: on hold; resumes when it's gone", async () => {
    const d = await dest();
    const c = await cat();
    const s = await createLater({ module: "destination-seo", data: seoData(d, c), runAt: min(10), actor: actor(admin), now: T0 });
    const other = await DestinationSeo.create(seoData(d, c, { metaTitle: "By hand" }));
    await runScheduleTick({ now: min(5) });
    assert.equal((await sched(s._id)).state, "held");
    await runScheduleTick({ now: min(10) });
    assert.equal(await DestinationSeo.countDocuments(), 1, "no duplicate created");

    await DestinationSeo.deleteOne({ _id: other._id });
    await runScheduleTick({ now: min(11) });
    // resumed by the sweep, then run (its time has passed)
    assert.equal((await sched(s._id)).state, "done");
    assert.ok(await DestinationSeo.findById(s.targetId));
  });

  test("destination deleted before the time: cancelled", async () => {
    const d = await dest();
    const s = await createLater({ module: "destination-seo", data: seoData(d, await cat()), runAt: min(10), actor: actor(admin), now: T0 });
    await Destination.deleteOne({ _id: d._id });
    await runScheduleTick({ now: min(10) });
    assert.equal((await sched(s._id)).state, "cancelled");
    assert.equal(await DestinationSeo.countDocuments(), 0);
  });

  test("reschedule and cancel work for a scheduled creation", async () => {
    const s = await createLater({ module: "destination-seo", data: seoData(await dest(), await cat()), runAt: min(10), actor: actor(scheduler), now: T0 });
    const moved = await rescheduleSchedule({ id: s._id, runAt: min(30), actor: actor(scheduler), now: T0 });
    assert.equal(new Date(moved.runAt).getTime(), min(30).getTime());
    await runScheduleTick({ now: min(10) });
    assert.equal(await DestinationSeo.countDocuments(), 0);
    await cancelSchedule({ id: s._id, actor: actor(scheduler), now: T0 });
    await runScheduleTick({ now: min(30) });
    assert.equal(await DestinationSeo.countDocuments(), 0);
  });
});
