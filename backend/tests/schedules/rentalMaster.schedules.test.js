// Stage 13: scheduling for Special Types and Sub-categories (activate /
// deactivate only) and Cities and Vehicle Types (content changes only).
// Plus a baseline of the existing master-data code, so its behaviour is pinned down.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, makeStaff, startDb } from "./helpers/db.js";
import { Vehicle } from "../../src/models/Vehicle.js";
import { VehiclePickUpDestination } from "../../src/models/VehiclePickUpDestination.js";
import { VehicleType } from "../../src/models/VehicleType.js";
import { RentalSpecialPage } from "../../src/models/RentalSpecialPage.js";
import { RentalSpecialType } from "../../src/models/RentalSpecialType.js";
import { RentalSpecialSubCategory } from "../../src/models/RentalSpecialSubCategory.js";
import "../../src/models/Authors.js";
import { ContentVersion } from "../../src/models/ContentVersion.js";
import { AuditLog } from "../../src/models/AuditLog.js";
import { ScheduledAction } from "../../src/models/ScheduledAction.js";
import { cancelSchedule, createSchedule, saveAndSchedule } from "../../src/schedules/schedule.service.js";
import { restoreVersion } from "../../src/schedules/restore.service.js";
import { runScheduleTick } from "../../src/schedules/runner.js";
import { typeController, destinationController } from "../../src/controllers/masterData.controller.js";
import { refuseSpecialTypeName, lookupSpecialPage } from "../../src/controllers/rentalSpecial.controller.js";
import { syncVehicleTypeName } from "../../src/controllers/vehicleTypeRename.js";

const T0 = new Date("2027-01-10T04:30:00Z");
const min = (n) => new Date(T0.getTime() + n * 60_000);

let db;
let admin;
let scheduler;
let wedding;
let delhiSub;
let delhi;
let traveller;
const actor = (s) => ({ id: s._id, name: s.name, role: s.role, permissions: s.permissions, email: s.email });
const sched = (id) => ScheduledAction.findById(id).lean();
const json = (d) => JSON.parse(JSON.stringify(d));
const schedule = (module, doc, action, at, who = admin) => createSchedule({ module, targetId: doc._id, action, runAt: at, actor: actor(who), now: T0 });
const content = (module, doc, data, at = min(10), who = admin) => saveAndSchedule({ module, targetId: doc._id, data, runAt: at, actor: actor(who), now: T0 });
const opens = async (query) => {
  const r = fakeRes();
  r.set = () => r;
  await lookupSpecialPage({ query: { type: "wedding-car", ...query } }, r);
  return r.statusCode === 200;
};

// The existing PATCH /master-data/type/:id chain: refuse, rename sync, update.
const patchType = async (id, body) => {
  const req = { params: { id: String(id) }, body };
  const res = fakeRes();
  let nextCalled = false;
  await refuseSpecialTypeName(req, res, () => {
    nextCalled = true;
  });
  if (!nextCalled) return res;
  await syncVehicleTypeName(req, res, async () => {
    await typeController.update(req, res);
  });
  // syncVehicleTypeName finishes after res.json; give it a moment.
  await new Promise((r) => setTimeout(r, 100));
  return res;
};

before(async () => {
  db = await startDb();
  await ScheduledAction.init();
  await RentalSpecialPage.init();
  await VehicleType.init();
  await VehiclePickUpDestination.init();
});
after(async () => db.stop());
beforeEach(async () => {
  await clearDb();
  admin = await makeStaff({ role: "admin" });
  scheduler = await makeStaff({ permissions: ["scheduling"] });
  wedding = await RentalSpecialType.create({ name: "Wedding Car", slug: "wedding-car" });
  delhiSub = await RentalSpecialSubCategory.create({ name: "Delhi", slug: "delhi" });
  delhi = await VehiclePickUpDestination.create({ name: "Delhi", slug: "delhi", content: "<p>old</p>" });
  traveller = await VehicleType.create({ name: "Traveller" });
});

/* ------------------------------------------------ special types and subs */

describe("Special types and sub-categories: scheduled activate / deactivate", () => {
  test("a type deactivates later: its pages are hidden; only status changes; logged", async () => {
    await RentalSpecialPage.create({ specialType: wedding._id, slug: "luxury", title: "Luxury" });
    const off = await schedule("rental-special-type", wedding, "unpublish", min(10));
    assert.equal(off.targetTitle, "Wedding Car");
    assert.match(off.history[0].note, /^Deactivate at/);
    assert.equal(off.warnings.length, 1);
    assert.match(off.warnings[0], /1 live page will be hidden while it is inactive: \/rental\/wedding-car\/luxury/);
    assert.equal(await opens({ slug: "luxury" }), true);

    await runScheduleTick({ now: min(10) });
    const live = await RentalSpecialType.findById(wedding._id).lean();
    assert.equal(live.status, "inactive");
    assert.equal(live.slug, "wedding-car");
    assert.equal(live.name, "Wedding Car");
    assert.equal(await opens({ slug: "luxury" }), false);
    assert.equal((await sched(off._id)).state, "done");

    const on = await schedule("rental-special-type", wedding, "publish", min(20));
    await runScheduleTick({ now: min(20) });
    assert.equal((await sched(on._id)).state, "done");
    assert.equal(await opens({ slug: "luxury" }), true);

    await new Promise((r) => setTimeout(r, 150));
    const logs = await AuditLog.find({ entityId: wedding._id, actionType: "STATUS_CHANGE" }).lean();
    assert.equal(logs.length, 2);
    assert.equal(logs[0].moduleName, "RentalSpecialType");
  });

  test("a sub-category deactivates: the pages under it are hidden, others stay", async () => {
    await RentalSpecialPage.create({ specialType: wedding._id, subCategory: delhiSub._id, slug: "luxury", title: "Luxury" });
    await RentalSpecialPage.create({ specialType: wedding._id, slug: "plain", title: "Plain" });
    const off = await schedule("rental-special-subcategory", delhiSub, "unpublish", min(10), scheduler);
    assert.match(off.warnings[0], /\/rental\/wedding-car\/delhi\/luxury/);
    await runScheduleTick({ now: min(10) });
    assert.equal((await RentalSpecialSubCategory.findById(delhiSub._id).lean()).status, "inactive");
    assert.equal(await opens({ sub: "delhi", slug: "luxury" }), false);
    assert.equal(await opens({ slug: "plain" }), true);
  });

  test("no warning when nothing live uses it; changed by hand first: cancels itself", async () => {
    const off = await schedule("rental-special-subcategory", delhiSub, "unpublish", min(10));
    assert.equal(off.warnings, undefined);
    await cancelSchedule({ id: off._id, actor: actor(admin), now: T0 });
    await RentalSpecialSubCategory.updateOne({ _id: delhiSub._id }, { status: "inactive" });
    const on = await schedule("rental-special-subcategory", delhiSub, "publish", min(20));
    await RentalSpecialSubCategory.updateOne({ _id: delhiSub._id }, { status: "active" });
    await runScheduleTick({ now: min(20) });
    assert.equal((await sched(on._id)).state, "cancelled");
  });

  test("content changes can't be scheduled; staff need Scheduling", async () => {
    await assert.rejects(content("rental-special-type", wedding, { ...json(wedding), name: "Other" }));
    const plain = await makeStaff({ permissions: ["master-pickup-destination"] });
    await assert.rejects(schedule("rental-special-type", wedding, "unpublish", min(10), plain), (e) => e.status === 403);
  });
});

/* ------------------------------------------------------------- cities */

describe("Cities: existing behaviour (baseline)", () => {
  test("the edit form's save rebuilds slug and canonical URL from the name", async () => {
    const res = fakeRes();
    await destinationController.update({ params: { id: String(delhi._id) }, body: { name: "New Delhi", content: "<p>x</p>" } }, res);
    assert.equal(res.statusCode, 200);
    const live = await VehiclePickUpDestination.findById(delhi._id).lean();
    assert.equal(live.slug, "new-delhi");
    assert.equal(live.canonicalUrl, "/rental/new-delhi");
  });
});

describe("Cities: scheduled content changes", () => {
  test("applies like Save changes; status never changes; saved copy; restore", async () => {
    const form = { ...json(delhi), content: "<p>new</p>", metaTitle: "Rent in Delhi", status: "inactive" };
    const { update } = await content("rental-city", delhi, form, min(10), scheduler);
    assert.deepEqual(update.changedFields.sort(), ["content", "metaTitle"]);
    await runScheduleTick({ now: min(10) });
    let live = await VehiclePickUpDestination.findById(delhi._id).lean();
    assert.equal(live.content, "<p>new</p>");
    assert.equal(live.metaTitle, "Rent in Delhi");
    assert.equal(live.status, "active");
    assert.equal(live.slug, "delhi");
    assert.equal(live.canonicalUrl, "/rental/delhi");

    const [copy] = await ContentVersion.find({ module: "rental-city", targetId: delhi._id }).lean();
    await restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) });
    live = await VehiclePickUpDestination.findById(delhi._id).lean();
    assert.equal(live.content, "<p>old</p>");
    assert.equal(live.slug, "delhi");
  });

  test("a scheduled rename behaves like the form (slug follows); a taken name is refused", async () => {
    await VehiclePickUpDestination.create({ name: "Goa", slug: "goa" });
    await assert.rejects(content("rental-city", delhi, { name: "Goa" }), /Another city already uses the name/);
    await content("rental-city", delhi, { name: "New Delhi" });
    await runScheduleTick({ now: min(10) });
    const live = await VehiclePickUpDestination.findById(delhi._id).lean();
    assert.equal(live.slug, "new-delhi");
    assert.equal(live.canonicalUrl, "/rental/new-delhi");
  });

  test("no activate / deactivate for cities", async () => {
    await assert.rejects(schedule("rental-city", delhi, "unpublish", min(10)), (e) => e.status === 400);
  });
});

/* ------------------------------------------------------- vehicle types */

describe("Vehicle types: existing behaviour (baseline)", () => {
  test("a special type's name is refused; a rename moves its vehicles to the new name", async () => {
    let res = await patchType(traveller._id, { name: "Wedding Car", status: "active" });
    assert.equal(res.statusCode, 409);
    const v = await Vehicle.create({ vehicleName: "Car", title: "Car rental", slug: "car", vehicleType: "Traveller", location: delhi._id, price: { daily: 100 }, fuelType: "diesel" });
    res = await patchType(traveller._id, { name: "Tempo Traveller", status: "active" });
    assert.equal(res.statusCode, 200);
    assert.equal((await VehicleType.findById(traveller._id).lean()).slug, "tempo-traveller");
    const lv = await Vehicle.findById(v._id).lean();
    assert.equal(lv.vehicleType, "Tempo Traveller");
    assert.equal(lv.canonicalUrl, "/rental/delhi/tempo-traveller/car");
  });
});

describe("Vehicle types: scheduled content changes", () => {
  test("a scheduled rename: slug follows, vehicles follow, status untouched; restore renames back", async () => {
    const v = await Vehicle.create({ vehicleName: "Car", title: "Car rental", slug: "car", vehicleType: "Traveller", location: delhi._id, price: { daily: 100 }, fuelType: "diesel" });
    const { update } = await content("vehicle-type", traveller, { name: "Tempo Traveller", status: "inactive" }, min(10), scheduler);
    assert.deepEqual(update.changedFields, ["name"]);
    await runScheduleTick({ now: min(10) });
    let live = await VehicleType.findById(traveller._id).lean();
    assert.equal(live.name, "Tempo Traveller");
    assert.equal(live.slug, "tempo-traveller");
    assert.equal(live.canonicalUrl, "/rental/tempo-traveller");
    assert.equal(live.status, "active");
    assert.equal((await Vehicle.findById(v._id).lean()).vehicleType, "Tempo Traveller");

    const [copy] = await ContentVersion.find({ module: "vehicle-type", targetId: traveller._id }).lean();
    await restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) });
    live = await VehicleType.findById(traveller._id).lean();
    assert.equal(live.name, "Traveller");
    assert.equal(live.slug, "traveller");
    assert.equal((await Vehicle.findById(v._id).lean()).vehicleType, "Traveller");
  });

  test("a special type's name or another type's name is refused when scheduling and at run time", async () => {
    await VehicleType.create({ name: "Sedan" });
    await assert.rejects(content("vehicle-type", traveller, { name: "Wedding Car" }), /special type already uses this name/);
    await assert.rejects(content("vehicle-type", traveller, { name: "Sedan" }), /Another vehicle type already uses/);

    const s = (await content("vehicle-type", traveller, { name: "Outstation" })).update;
    await RentalSpecialType.create({ name: "Outstation", slug: "outstation" });
    await runScheduleTick({ now: min(10) });
    assert.notEqual((await sched(s._id)).state, "done");
    assert.equal((await VehicleType.findById(traveller._id).lean()).name, "Traveller", "nothing changed");
  });
});
