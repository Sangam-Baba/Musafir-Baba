// Stage 12: scheduled publishing for special rental pages (Special Pages,
// Category + Sub-category Pages, a special type's own page). Plus a baseline
// of the existing special-page controller, so its behaviour is pinned down.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, makeStaff, startDb } from "./helpers/db.js";
import { RentalSpecialPage } from "../../src/models/RentalSpecialPage.js";
import { RentalSpecialType } from "../../src/models/RentalSpecialType.js";
import { RentalSpecialSubCategory } from "../../src/models/RentalSpecialSubCategory.js";
import "../../src/models/Authors.js";
import { ContentVersion } from "../../src/models/ContentVersion.js";
import { AuditLog } from "../../src/models/AuditLog.js";
import { ScheduledAction } from "../../src/models/ScheduledAction.js";
import { createSchedule, saveAndSchedule } from "../../src/schedules/schedule.service.js";
import { restoreVersion } from "../../src/schedules/restore.service.js";
import { runScheduleTick } from "../../src/schedules/runner.js";
import { createSpecialPage, lookupSpecialPage, updateSpecialPage } from "../../src/controllers/rentalSpecial.controller.js";

const T0 = new Date("2027-01-10T04:30:00Z");
const min = (n) => new Date(T0.getTime() + n * 60_000);

let db;
let admin;
let scheduler;
let wedding;
let delhi;
const actor = (s) => ({ id: s._id, name: s.name, role: s.role, permissions: s.permissions, email: s.email });
const sched = (id) => ScheduledAction.findById(id).lean();
const reload = (id) => RentalSpecialPage.findById(id).lean();
const json = (d) => JSON.parse(JSON.stringify(d));
const schedule = (doc, action, at, who = admin) => createSchedule({ module: "rental-special-page", targetId: doc._id, action, runAt: at, actor: actor(who), now: T0 });
const content = (doc, data, at = min(10), who = admin) => saveAndSchedule({ module: "rental-special-page", targetId: doc._id, data, runAt: at, actor: actor(who), now: T0 });

// Creates a page through the existing controller (which also makes the combo page).
const createPage = async (body) => {
  const r = fakeRes();
  await createSpecialPage({ body: { specialType: String(wedding._id), title: "Page", ...body } }, r);
  assert.equal(r.statusCode, 201, JSON.stringify(r.body));
  return r.body.data;
};
const opens = async (query) => {
  const r = fakeRes();
  r.set = () => r;
  await lookupSpecialPage({ query: { type: "wedding-car", ...query } }, r);
  return r.statusCode === 200;
};
const comboOf = (sub) => RentalSpecialPage.findOne({ specialType: wedding._id, subCategory: sub._id, slug: "" }).lean();

before(async () => {
  db = await startDb();
  await ScheduledAction.init();
  await RentalSpecialPage.init();
});
after(async () => db.stop());
beforeEach(async () => {
  await clearDb();
  admin = await makeStaff({ role: "admin" });
  scheduler = await makeStaff({ permissions: ["scheduling"] });
  wedding = await RentalSpecialType.create({ name: "Wedding Car", slug: "wedding-car" });
  delhi = await RentalSpecialSubCategory.create({ name: "Delhi", slug: "delhi" });
});

describe("Special pages: existing behaviour (baseline)", () => {
  test("a page with a sub-category creates its combo page; a page shows only while it, its type and sub-category are active", async () => {
    const p = await createPage({ subCategory: String(delhi._id), slug: "luxury" });
    const combo = await comboOf(delhi);
    assert.ok(combo, "combo page created automatically");
    assert.equal(combo.status, "active");
    assert.equal(await opens({ sub: "delhi", slug: "luxury" }), true);
    await RentalSpecialSubCategory.updateOne({ _id: delhi._id }, { status: "inactive" });
    assert.equal(await opens({ sub: "delhi", slug: "luxury" }), false);
    await RentalSpecialSubCategory.updateOne({ _id: delhi._id }, { status: "active" });
    await updateSpecialPage({ params: { id: String(p._id) }, body: { status: "inactive" } }, fakeRes());
    assert.equal(await opens({ sub: "delhi", slug: "luxury" }), false);
  });
});

describe("Special pages: scheduled activate / deactivate", () => {
  test("activates, deactivates later; only status changes; named by its address; logged", async () => {
    const p = await createPage({ slug: "luxury", status: "inactive", title: "Luxury cars" });
    const on = await schedule(p, "publish", min(10));
    const off = await schedule(p, "unpublish", min(60));
    assert.equal(on.targetTitle, "Luxury cars · /rental/wedding-car/luxury");
    assert.match(on.history[0].note, /^Activate at/);
    assert.equal(on.state, "pending", "no approval step");

    await runScheduleTick({ now: min(10) });
    assert.equal((await reload(p._id)).status, "active");
    assert.equal(await opens({ slug: "luxury" }), true);
    await runScheduleTick({ now: min(60) });
    const live = await reload(p._id);
    assert.equal(live.status, "inactive");
    assert.equal(live.slug, "luxury");
    assert.equal(await opens({ slug: "luxury" }), false);
    assert.equal((await sched(off._id)).state, "done");

    await new Promise((r) => setTimeout(r, 150));
    const logs = await AuditLog.find({ entityId: p._id, actionType: "STATUS_CHANGE" }).lean();
    assert.equal(logs.length, 2);
    assert.equal(logs[0].moduleName, "RentalSpecialPage");
  });

  test("activating while its type is inactive warns it stays hidden (never blocks)", async () => {
    const p = await createPage({ slug: "luxury", status: "inactive" });
    await RentalSpecialType.updateOne({ _id: wedding._id }, { status: "inactive" });
    const on = await schedule(p, "publish", min(10));
    assert.equal(on.state, "pending");
    assert.equal(on.warnings.length, 1);
    assert.match(on.warnings[0], /special type “Wedding Car” is inactive/);
  });

  test("deactivating a combo page warns the pages below stay live; they do", async () => {
    await createPage({ subCategory: String(delhi._id), slug: "luxury" });
    const combo = await comboOf(delhi);
    const off = await schedule(combo, "unpublish", min(10));
    assert.match(off.warnings[0], /pages below it .* stay live/);
    await runScheduleTick({ now: min(10) });
    assert.equal((await reload(combo._id)).status, "inactive");
    assert.equal(await opens({ slug: "delhi" }), false, "combo page hidden");
    assert.equal(await opens({ sub: "delhi", slug: "luxury" }), true, "page below still live");
  });

  test("activated by hand before the time: cancels itself; staff need Scheduling", async () => {
    const p = await createPage({ slug: "luxury", status: "inactive" });
    const on = await schedule(p, "publish", min(10), scheduler);
    await updateSpecialPage({ params: { id: String(p._id) }, body: { status: "active" } }, fakeRes());
    await runScheduleTick({ now: min(10) });
    assert.equal((await sched(on._id)).state, "cancelled");

    const plain = await makeStaff({ permissions: ["master-pickup-destination"] });
    const p2 = await createPage({ slug: "other", status: "inactive" });
    await assert.rejects(schedule(p2, "publish", min(10), plain), (e) => e.status === 403);
  });
});

describe("Special pages: scheduled content changes", () => {
  test("same clean-up as Save changes; status untouched; saved copy; restore", async () => {
    const p = await createPage({ slug: "luxury", content: "<p>old</p>" });
    const form = {
      ...json(await reload(p._id)),
      content: "<p>new</p>",
      status: "inactive",
      author: "",
      relatedPages: [
        { kind: "special", ref: String(p._id) },
        { kind: "special", ref: String(p._id) },
        { kind: "bogus", ref: "x" },
      ],
    };
    const { update } = await content(p, form, min(10), scheduler);
    assert.deepEqual(update.changedFields.sort(), ["content", "relatedPages"]);

    await runScheduleTick({ now: min(10) });
    const live = await reload(p._id);
    assert.equal(live.content, "<p>new</p>");
    assert.equal(live.relatedPages.length, 1, "duplicates and bad entries dropped, as the save does");
    assert.equal(live.status, "active");
    assert.equal(live.slug, "luxury");

    const [copy] = await ContentVersion.find({ module: "rental-special-page", targetId: p._id }).lean();
    await restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) });
    assert.equal((await reload(p._id)).content, "<p>old</p>");
  });

  test("the address can't be scheduled (permalink, sub-category, special type)", async () => {
    const p = await createPage({ slug: "luxury" });
    const other = await RentalSpecialType.create({ name: "Outstation", slug: "outstation" });
    const base = json(await reload(p._id));
    await assert.rejects(content(p, { ...base, slug: "premium" }), /address .* can't be scheduled/);
    await assert.rejects(content(p, { ...base, subCategory: String(delhi._id) }), /address .* can't be scheduled/);
    await assert.rejects(content(p, { ...base, specialType: String(other._id) }), /address .* can't be scheduled/);
  });

  test("a combo page's content can be scheduled", async () => {
    await createPage({ subCategory: String(delhi._id), slug: "luxury" });
    const combo = await comboOf(delhi);
    await content(combo, { ...json(combo), title: "Wedding cars in Delhi" });
    await runScheduleTick({ now: min(10) });
    const live = await reload(combo._id);
    assert.equal(live.title, "Wedding cars in Delhi");
    assert.equal(live.slug, "");
  });

  test("restoring a copy from before an address change brings back content only", async () => {
    const p = await createPage({ slug: "luxury", content: "<p>old</p>" });
    await content(p, { content: "<p>new</p>" });
    await runScheduleTick({ now: min(10) });
    await updateSpecialPage({ params: { id: String(p._id) }, body: { slug: "premium" } }, fakeRes());
    const [copy] = await ContentVersion.find({ module: "rental-special-page", targetId: p._id }).lean();
    const result = await restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) });
    assert.deepEqual(result.fields, ["content"]);
    const live = await reload(p._id);
    assert.equal(live.content, "<p>old</p>");
    assert.equal(live.slug, "premium", "address kept");
  });
});
