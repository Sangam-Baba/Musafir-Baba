// Stage 11: scheduled publishing for rental Vehicles and City + Type Pages.
// Plus a baseline of the existing controllers, so their behaviour is pinned down.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, makeStaff, startDb } from "./helpers/db.js";
import { Vehicle } from "../../src/models/Vehicle.js";
import { VehiclePickUpDestination } from "../../src/models/VehiclePickUpDestination.js";
import { VehicleType } from "../../src/models/VehicleType.js";
import { RentalCityPage } from "../../src/models/RentalCityPage.js";
import { ContentVersion } from "../../src/models/ContentVersion.js";
import { AuditLog } from "../../src/models/AuditLog.js";
import { ScheduledAction } from "../../src/models/ScheduledAction.js";
import { cancelSchedule, createSchedule, saveAndSchedule } from "../../src/schedules/schedule.service.js";
import { restoreVersion } from "../../src/schedules/restore.service.js";
import { runScheduleTick } from "../../src/schedules/runner.js";
import { getAllPublishedVehicle, updateVehicle } from "../../src/controllers/vehicle.controller.js";
import { getRentalCityPageForPair, updateRentalCityPage } from "../../src/controllers/rentalCityPage.controller.js";

const T0 = new Date("2027-01-10T04:30:00Z");
const min = (n) => new Date(T0.getTime() + n * 60_000);

let db;
let admin;
let scheduler;
let delhi;
let goa;
let traveller;
let sedan;
const actor = (s) => ({ id: s._id, name: s.name, role: s.role, permissions: s.permissions, email: s.email });
const sched = (id) => ScheduledAction.findById(id).lean();
const json = (d) => JSON.parse(JSON.stringify(d));
let n = 0;

before(async () => {
  db = await startDb();
  await ScheduledAction.init();
  await RentalCityPage.init();
});
after(async () => db.stop());
beforeEach(async () => {
  await clearDb();
  admin = await makeStaff({ role: "admin" });
  scheduler = await makeStaff({ permissions: ["scheduling"] });
  delhi = await VehiclePickUpDestination.create({ name: "Delhi", slug: "delhi" });
  goa = await VehiclePickUpDestination.create({ name: "Goa", slug: "goa" });
  traveller = await VehicleType.create({ name: "Traveller" });
  sedan = await VehicleType.create({ name: "Sedan" });
});

/* ------------------------------------------------------------- vehicles */

const vehicle = (over = {}) => {
  n += 1;
  return Vehicle.create({ vehicleName: `Car ${n}`, title: `Car ${n} rental`, slug: `car-${n}`, vehicleType: "Traveller", location: delhi._id, price: { daily: 100 }, fuelType: "diesel", ...over });
};
const reloadV = (id) => Vehicle.findById(id).lean();
const scheduleV = (doc, action, at, who = admin) => createSchedule({ module: "vehicle", targetId: doc._id, action, runAt: at, actor: actor(who), now: T0 });
const contentV = (doc, data, at = min(10), who = admin) => saveAndSchedule({ module: "vehicle", targetId: doc._id, data, runAt: at, actor: actor(who), now: T0 });
const listed = async (doc) => {
  const r = fakeRes();
  r.set = () => r;
  await getAllPublishedVehicle({ query: {} }, r);
  assert.equal(r.statusCode, 200);
  return (r.body?.data || []).some((v) => String(v._id) === String(doc._id));
};

describe("Vehicles: existing behaviour (baseline)", () => {
  test("canonical URL is built from city, type and slug; a title-only edit rebuilds the slug", async () => {
    const v = await vehicle({ canonicalUrl: undefined });
    assert.equal(v.canonicalUrl, `/rental/delhi/traveller/${v.slug}`);
    await updateVehicle({ params: { id: String(v._id) }, body: { title: "Brand New Title" } }, fakeRes());
    assert.equal((await reloadV(v._id)).slug, "brand-new-title", "existing hook: title without slug renames the slug");
  });

  test("a permalink already used in the same city is refused", async () => {
    const a = await vehicle();
    const b = await vehicle();
    const r = fakeRes();
    await updateVehicle({ params: { id: String(b._id) }, body: { slug: a.slug } }, r);
    assert.equal(r.statusCode, 409);
  });
});

describe("Vehicles: scheduled publish / unpublish", () => {
  test("publishes a draft, unpublishes later; only status changes; logged", async () => {
    const v = await vehicle({ status: "draft", canonicalUrl: "https://example.com/custom" });
    const on = await scheduleV(v, "publish", min(10));
    const off = await scheduleV(v, "unpublish", min(60));
    assert.equal(on.state, "pending", "no approval step");
    assert.equal(await listed(v), false);

    await runScheduleTick({ now: min(10) });
    let live = await reloadV(v._id);
    assert.equal(live.status, "published");
    assert.equal(live.slug, v.slug);
    assert.equal(live.canonicalUrl, "https://example.com/custom", "canonical URL left alone");
    assert.equal(await listed(v), true);

    await runScheduleTick({ now: min(60) });
    live = await reloadV(v._id);
    assert.equal(live.status, "draft");
    assert.equal(await listed(v), false);
    assert.equal((await sched(off._id)).state, "done");

    await new Promise((r) => setTimeout(r, 150));
    const logs = await AuditLog.find({ entityId: v._id, actionType: "STATUS_CHANGE" }).lean();
    assert.equal(logs.length, 2);
    assert.equal(logs[0].moduleName, "Vehicle");
  });

  test("published by hand before the time: cancels itself", async () => {
    const v = await vehicle({ status: "draft" });
    const on = await scheduleV(v, "publish", min(10));
    await updateVehicle({ params: { id: String(v._id) }, body: { ...json(await reloadV(v._id)), status: "published" } }, fakeRes());
    await runScheduleTick({ now: min(10) });
    const s = await sched(on._id);
    assert.equal(s.state, "cancelled");
    assert.match(s.reason, /published by hand/);
  });

  test("cancelling leaves the vehicle as it is; staff need Scheduling", async () => {
    const v = await vehicle();
    const off = await scheduleV(v, "unpublish", min(10));
    await cancelSchedule({ id: off._id, actor: actor(admin), now: T0 });
    await runScheduleTick({ now: min(10) });
    assert.equal((await reloadV(v._id)).status, "published");

    assert.equal((await scheduleV(await vehicle({ status: "draft" }), "publish", min(10), scheduler)).state, "pending");
    const plain = await makeStaff({ permissions: ["vehicle"] });
    await assert.rejects(scheduleV(await vehicle({ status: "draft" }), "publish", min(10), plain), (e) => e.status === 403);
  });
});

describe("Vehicles: scheduled content changes", () => {
  test("a title change keeps the slug (like the edit form); status untouched; saved copy; restore", async () => {
    const v = await vehicle({ excerpt: "old" });
    const form = { ...json(await reloadV(v._id)), title: "Shiny New Title", excerpt: "new", status: "draft" };
    const { update } = await contentV(v, form, min(10), scheduler);
    assert.deepEqual(update.changedFields.sort(), ["excerpt", "title"]);

    await runScheduleTick({ now: min(10) });
    const live = await reloadV(v._id);
    assert.equal(live.title, "Shiny New Title");
    assert.equal(live.excerpt, "new");
    assert.equal(live.slug, v.slug, "slug kept, as the edit form keeps it");
    assert.equal(live.status, "published");

    const [copy] = await ContentVersion.find({ module: "vehicle", targetId: v._id }).lean();
    await restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) });
    const restored = await reloadV(v._id);
    assert.equal(restored.title, v.title);
    assert.equal(restored.slug, v.slug);
  });

  test("a permalink already used in the same city is refused; another city is fine", async () => {
    const a = await vehicle();
    const b = await vehicle();
    await assert.rejects(contentV(b, { slug: a.slug }), /already uses this permalink/);
    await contentV(b, { slug: a.slug, location: String(goa._id) });
    await runScheduleTick({ now: min(10) });
    const live = await reloadV(b._id);
    assert.equal(live.slug, a.slug);
    assert.equal(live.canonicalUrl, `/rental/goa/traveller/${a.slug}`, "canonical follows like a manual edit");
  });
});

/* ---------------------------------------------------- city + type pages */

const cityPage = (over = {}) => RentalCityPage.create({ location: delhi._id, vehicleType: traveller._id, title: "Traveller hire in Delhi", ...over });
const reloadP = (id) => RentalCityPage.findById(id).lean();
const scheduleP = (doc, action, at, who = admin) => createSchedule({ module: "rental-city-page", targetId: doc._id, action, runAt: at, actor: actor(who), now: T0 });
const contentP = (doc, data, at = min(10), who = admin) => saveAndSchedule({ module: "rental-city-page", targetId: doc._id, data, runAt: at, actor: actor(who), now: T0 });
const shown = async () => {
  const r = fakeRes();
  r.set = () => r;
  await getRentalCityPageForPair({ query: { location: String(delhi._id), type: String(traveller._id) } }, r);
  return r.statusCode === 200;
};

describe("City + Type Pages: existing behaviour (baseline)", () => {
  test("only an active page is used; one page per city + type", async () => {
    const p = await cityPage({ status: "inactive" });
    assert.equal(await shown(), false);
    await updateRentalCityPage({ params: { id: String(p._id) }, body: { status: "active" } }, fakeRes());
    assert.equal(await shown(), true);
    const other = await cityPage({ location: goa._id });
    const r = fakeRes();
    await updateRentalCityPage({ params: { id: String(other._id) }, body: { location: String(delhi._id) } }, r);
    assert.equal(r.statusCode, 409);
  });
});

describe("City + Type Pages: scheduled activate / deactivate", () => {
  test("activates, deactivates later; titled “Delhi · Traveller”; Activate wording; logged", async () => {
    const p = await cityPage({ status: "inactive" });
    const on = await scheduleP(p, "publish", min(10));
    const off = await scheduleP(p, "unpublish", min(60));
    assert.equal(on.targetTitle, "Delhi · Traveller");
    assert.match(on.history[0].note, /^Activate at/);
    assert.equal(off.warnings.length, 1);
    assert.match(off.warnings[0], /keeps opening, with an automatic heading/);

    await runScheduleTick({ now: min(10) });
    assert.equal((await reloadP(p._id)).status, "active");
    assert.equal(await shown(), true);
    await runScheduleTick({ now: min(60) });
    assert.equal((await reloadP(p._id)).status, "inactive");
    assert.equal(await shown(), false);

    await new Promise((r) => setTimeout(r, 150));
    const logs = await AuditLog.find({ entityId: p._id, actionType: "STATUS_CHANGE" }).lean();
    assert.equal(logs.length, 2);
  });

  test("activated by hand before the time: cancels itself", async () => {
    const p = await cityPage({ status: "inactive" });
    const on = await scheduleP(p, "publish", min(10));
    await updateRentalCityPage({ params: { id: String(p._id) }, body: { status: "active" } }, fakeRes());
    await runScheduleTick({ now: min(10) });
    assert.equal((await sched(on._id)).state, "cancelled");
  });
});

describe("City + Type Pages: scheduled content changes", () => {
  test("only the fields the form saves; status untouched; saved copy; restore", async () => {
    const p = await cityPage({ content: "<p>old</p>" });
    const form = { ...json(await reloadP(p._id)), content: "<p>new</p>", status: "inactive", somethingElse: "x" };
    const { update } = await contentP(p, form, min(10), scheduler);
    assert.deepEqual(update.changedFields, ["content"]);
    await runScheduleTick({ now: min(10) });
    const live = await reloadP(p._id);
    assert.equal(live.content, "<p>new</p>");
    assert.equal(live.status, "active");

    const [copy] = await ContentVersion.find({ module: "rental-city-page", targetId: p._id }).lean();
    await restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) });
    assert.equal((await reloadP(p._id)).content, "<p>old</p>");
  });

  test("moving to a city + type that already has a page is refused", async () => {
    await cityPage();
    const other = await cityPage({ location: goa._id });
    await assert.rejects(contentP(other, { location: String(delhi._id) }), /already exists/);
    await contentP(other, { vehicleType: String(sedan._id) });
    await runScheduleTick({ now: min(10) });
    assert.equal(String((await reloadP(other._id)).vehicleType), String(sedan._id));
  });
});
