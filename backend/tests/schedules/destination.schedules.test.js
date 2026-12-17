// Stage 3: scheduled publish / unpublish for destinations.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, makePackage, makeStaff, seedBasics, startDb } from "./helpers/db.js";
import { Destination } from "../../src/models/Destination.js";
import { AuditLog } from "../../src/models/AuditLog.js";
import { ScheduledAction } from "../../src/models/ScheduledAction.js";
import { cancelSchedule, createSchedule, listSchedules, saveAndSchedule } from "../../src/schedules/schedule.service.js";
import { runScheduleTick } from "../../src/schedules/runner.js";
import { updateDestination } from "../../src/controllers/destination.controller.js";
import { fakeRes } from "./helpers/db.js";

const T0 = new Date("2027-01-10T04:30:00Z");
const min = (n) => new Date(T0.getTime() + n * 60_000);

let db;
let admin;
let scheduler;
let plain;
const actor = (s) => ({ id: s._id, name: s.name, role: s.role, permissions: s.permissions });
const reload = (id) => Destination.findById(id).lean();
const sched = (id) => ScheduledAction.findById(id).lean();
let n = 0;
const make = (over = {}) => {
  n += 1;
  return Destination.create({ name: `Dest ${n}`, country: "India", state: `State ${n}`, ...over });
};
const schedule = (d, action, at, who = admin) => createSchedule({ module: "destination", targetId: d._id, action, runAt: at, actor: actor(who), now: T0 });

before(async () => {
  db = await startDb();
  await ScheduledAction.init();
});
after(async () => db.stop());
beforeEach(async () => {
  await clearDb();
  admin = await makeStaff({ role: "admin" });
  // Scheduling only, no destination or approve permissions.
  scheduler = await makeStaff({ permissions: ["scheduling"] });
  plain = await makeStaff({ permissions: ["destination"] });
});

describe("destination publish / unpublish", () => {
  test("publishes a draft at its time and unpublishes later; logged", async () => {
    const d = await make();
    const pub = await schedule(d, "publish", min(10));
    const un = await schedule(d, "unpublish", min(60));
    assert.equal(pub.state, "pending");

    await runScheduleTick({ now: min(9) });
    assert.equal((await reload(d._id)).status, "draft");

    await runScheduleTick({ now: min(10) });
    const live = await reload(d._id);
    assert.equal(live.status, "published");
    assert.equal(live.slug, d.slug, "slug unchanged");
    assert.equal((await sched(pub._id)).state, "done");

    await runScheduleTick({ now: min(60) });
    assert.equal((await reload(d._id)).status, "draft");
    assert.equal((await sched(un._id)).state, "done");

    await new Promise((r) => setTimeout(r, 150));
    const logs = await AuditLog.find({ entityId: d._id, actionType: "STATUS_CHANGE" }).lean();
    assert.equal(logs.length, 2);
    assert.equal(logs[0].moduleName, "Destination");
  });

  test("staff with Scheduling don't need approval for destinations", async () => {
    const d = await make();
    const pub = await schedule(d, "publish", min(10), scheduler);
    assert.equal(pub.state, "pending");
  });

  test("staff without Scheduling can't schedule", async () => {
    const d = await make();
    await assert.rejects(schedule(d, "publish", min(10), plain), (e) => e.status === 403);
  });

  test("already live: nothing to publish (destination wording)", async () => {
    const d = await make({ status: "published" });
    await assert.rejects(schedule(d, "publish", min(10)), /already live, so there is nothing to publish/);
  });

  test("published by hand before the time: the schedule cancels itself and changes nothing", async () => {
    const d = await make();
    const pub = await schedule(d, "publish", min(10));
    await updateDestination({ params: { id: String(d._id) }, body: { status: "published" } }, fakeRes());
    await runScheduleTick({ now: min(10) });
    const s = await sched(pub._id);
    assert.equal(s.state, "cancelled");
    assert.match(s.reason, /published by hand/);
  });

  test("unpublished by hand before a scheduled unpublish: cancelled", async () => {
    const d = await make({ status: "published" });
    const un = await schedule(d, "unpublish", min(10));
    await updateDestination({ params: { id: String(d._id) }, body: { status: "draft" } }, fakeRes());
    await runScheduleTick({ now: min(10) });
    assert.equal((await sched(un._id)).state, "cancelled");
    assert.match((await sched(un._id)).reason, /destination is already draft/);
  });

  test("cancelling a scheduled publish leaves the destination as it is", async () => {
    const d = await make();
    const pub = await schedule(d, "publish", min(10));
    await cancelSchedule({ id: pub._id, actor: actor(admin), now: T0 });
    await runScheduleTick({ now: min(10) });
    assert.equal((await reload(d._id)).status, "draft");
  });

  test("deleted destination: schedule cancels itself", async () => {
    const d = await make();
    const pub = await schedule(d, "publish", min(10));
    await Destination.deleteOne({ _id: d._id });
    await runScheduleTick({ now: min(10) });
    assert.equal((await sched(pub._id)).state, "cancelled");
  });

  test("other fields edited by hand don't stop a scheduled publish", async () => {
    const d = await make({ description: "a" });
    const pub = await schedule(d, "publish", min(10));
    await updateDestination({ params: { id: String(d._id) }, body: { description: "b" } }, fakeRes());
    await runScheduleTick({ now: min(10) });
    assert.equal((await sched(pub._id)).state, "done");
    const live = await reload(d._id);
    assert.equal(live.status, "published");
    assert.equal(live.description, "b");
  });

  test("Save & schedule is available for destinations (Stage 7)", async () => {
    const d = await make();
    const r = await saveAndSchedule({ module: "destination", targetId: d._id, data: { description: "x" }, runAt: min(10), actor: actor(admin), now: T0 });
    assert.deepEqual(r.update.changedFields, ["description"]);
  });

  test("list filters by section", async () => {
    const d = await make();
    await schedule(d, "publish", min(10));
    const res = await listSchedules({ module: "destination", state: "active", actor: actor(admin) });
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].targetTitle, d.name);
  });
});

describe("parent / sub-destination warnings (never block)", () => {
  test("publishing a sub-destination whose parent is a draft warns", async () => {
    const parent = await make({ name: "Himachal" });
    const child = await make({ name: "Manali", parent: parent._id });
    const pub = await schedule(child, "publish", min(10));
    assert.equal(pub.state, "pending");
    assert.match(pub.warnings[0], /parent destination “Himachal” is a draft/);
    assert.match(pub.history[0].note, /Note: .*Himachal/);
  });

  test("parent scheduled to publish later warns; earlier doesn't", async () => {
    const parent = await make({ name: "Kerala" });
    const child = await make({ name: "Munnar", parent: parent._id });
    await schedule(parent, "publish", min(30));
    const late = await schedule(child, "publish", min(10));
    assert.match(late.warnings[0], /scheduled to publish later/);
    await ScheduledAction.deleteMany({ targetId: child._id });

    const child2 = await make({ name: "Alleppey", parent: parent._id });
    const ok = await schedule(child2, "publish", min(40));
    assert.equal(ok.warnings, undefined);
  });

  test("unpublishing a parent warns about live sub-destinations and live packages", async () => {
    const basics = await seedBasics();
    const parent = await make({ name: "Uttarakhand", status: "published" });
    await make({ name: "Rishikesh", parent: parent._id, status: "published" });
    await makePackage({ ...basics, destination: parent }, { status: "published" });
    const un = await schedule(parent, "unpublish", min(10));
    assert.equal(un.warnings.length, 2);
    assert.match(un.warnings[0], /Rishikesh/);
    assert.match(un.warnings[1], /1 live package uses/);
  });

  test("when a sub-destination publishes while its parent is still a draft, the history says so", async () => {
    const parent = await make({ name: "Sikkim" });
    const child = await make({ name: "Gangtok", parent: parent._id });
    const pub = await schedule(child, "publish", min(10));
    await runScheduleTick({ now: min(10) });
    const s = await sched(pub._id);
    assert.equal(s.state, "done");
    assert.match(s.history.at(-1).note, /Published\. Note: .*Sikkim/);
  });
});
