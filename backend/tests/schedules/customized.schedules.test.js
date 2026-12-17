// Stage 5: scheduling for Customized Packages (same rules as packages).
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, makeStaff, seedBasics, startDb, userOf } from "./helpers/db.js";
import { CustomizedTourPackage } from "../../src/models/CustomizedTourPackage.js";
import { ContentVersion } from "../../src/models/ContentVersion.js";
import { AuditLog } from "../../src/models/AuditLog.js";
import { ScheduledAction } from "../../src/models/ScheduledAction.js";
import { approveSchedule, createSchedule, saveAndSchedule } from "../../src/schedules/schedule.service.js";
import { restoreVersion } from "../../src/schedules/restore.service.js";
import { runScheduleTick } from "../../src/schedules/runner.js";
import { rejectCustomizedTourUpdates, updateCustomizedTourPackage } from "../../src/controllers/customizedTourPackage.controller.js";

const T0 = new Date("2027-01-10T04:30:00Z");
const min = (n) => new Date(T0.getTime() + n * 60_000);

let db;
let basics;
let admin;
let staffA;
let scheduler;
const actor = (s) => ({ id: s._id, name: s.name, role: s.role, permissions: s.permissions, email: s.email });
const reload = (id) => CustomizedTourPackage.findById(id).lean();
const sched = (id) => ScheduledAction.findById(id).lean();
const pending = (data, at = new Date("2027-01-01T00:00:00Z")) => ({ data, updatedBy: "Staff", updatedAt: at });
let n = 0;
const make = (over = {}) => {
  n += 1;
  return CustomizedTourPackage.create({
    title: `Custom ${n}`,
    slug: `custom-${n}`,
    destination: basics.destination._id,
    plans: [{ title: "Std", include: "x", price: 100 }],
    status: "draft",
    ...over,
  });
};
const schedule = (p, action, at, who = admin) => createSchedule({ module: "customized", targetId: p._id, action, runAt: at, actor: actor(who), now: T0 });

before(async () => {
  db = await startDb();
  await ScheduledAction.init();
  await CustomizedTourPackage.init();
});
after(async () => db.stop());
beforeEach(async () => {
  await clearDb();
  basics = await seedBasics();
  admin = await makeStaff({ role: "admin" });
  staffA = await makeStaff({ permissions: ["customized-tour-package", "holidays-approve", "scheduling"] });
  scheduler = await makeStaff({ permissions: ["customized-tour-package", "scheduling"] });
});

describe("customized publish / unpublish", () => {
  test("publishes a plain draft at its time, unpublishes later; logged", async () => {
    const p = await make();
    const pub = await schedule(p, "publish", min(10));
    const un = await schedule(p, "unpublish", min(60));
    assert.match(un.warnings[0], /stay on most website pages/);
    await runScheduleTick({ now: min(10) });
    assert.equal((await reload(p._id)).status, "published");
    assert.equal((await sched(pub._id)).state, "done");
    await runScheduleTick({ now: min(60) });
    assert.equal((await reload(p._id)).status, "draft");
    await new Promise((r) => setTimeout(r, 150));
    const logs = await AuditLog.find({ entityId: p._id, actionType: "STATUS_CHANGE" }).lean();
    assert.equal(logs.length, 2);
    assert.equal(logs[0].moduleName, "CustomizedTourPackage");
  });

  test("publishes waiting changes like Approve does", async () => {
    const p = await make({ status: "published", title: "Old", pendingUpdates: pending({ title: "New" }) });
    const pub = await schedule(p, "publish", min(10));
    assert.equal(pub.withChanges, true);
    await runScheduleTick({ now: min(10) });
    const live = await reload(p._id);
    assert.equal(live.title, "New");
    assert.equal(live.pendingUpdates, null);
  });

  test("waiting changes edited after scheduling: held, nothing changes", async () => {
    const p = await make({ status: "published", title: "Old", pendingUpdates: pending({ title: "New" }) });
    const pub = await schedule(p, "publish", min(10));
    await updateCustomizedTourPackage({ user: userOf(admin), params: { id: String(p._id) }, body: { title: "Newer" } }, fakeRes());
    await runScheduleTick({ now: min(10) });
    assert.equal((await sched(pub._id)).state, "held");
    assert.equal((await reload(p._id)).title, "Old");
  });

  test("waiting changes rejected before the time: cancelled", async () => {
    const p = await make({ status: "published", pendingUpdates: pending({ title: "New" }) });
    const pub = await schedule(p, "publish", min(10));
    await rejectCustomizedTourUpdates({ params: { id: String(p._id) } }, fakeRes());
    await runScheduleTick({ now: min(10) });
    assert.equal((await sched(pub._id)).state, "cancelled");
  });

  test("staff without Approve package changes: waits for approval; an approver approves", async () => {
    const p = await make();
    const pub = await schedule(p, "publish", min(10), scheduler);
    assert.equal(pub.state, "awaiting_approval");
    await runScheduleTick({ now: min(10) });
    assert.equal((await reload(p._id)).status, "draft", "nothing runs before approval");

    const p2 = await make();
    const pub2 = await schedule(p2, "publish", min(30), scheduler);
    await approveSchedule({ id: pub2._id, actor: actor(staffA), now: T0 });
    await runScheduleTick({ now: min(30) });
    assert.equal((await reload(p2._id)).status, "published");
  });

  test("staff with Approve package changes schedule directly", async () => {
    const p = await make();
    assert.equal((await schedule(p, "publish", min(10), staffA)).state, "pending");
  });
});

describe("customized content changes and restore", () => {
  test("Save & schedule applies only the changed fields, saves a copy, leaves waiting changes; restore puts it back", async () => {
    const p = await make({ status: "published", description: "old", pendingUpdates: pending({ description: "staff work" }) });
    const form = { ...JSON.parse(JSON.stringify(await reload(p._id))), description: "scheduled" };
    const { update } = await saveAndSchedule({ module: "customized", targetId: p._id, data: form, runAt: min(10), actor: actor(admin), now: T0 });
    assert.deepEqual(update.changedFields, ["description"]);
    await runScheduleTick({ now: min(10) });

    let live = await reload(p._id);
    assert.equal(live.description, "scheduled");
    assert.equal(live.status, "published");
    assert.equal(live.slug, p.slug);
    assert.equal(live.pendingUpdates.data.description, "staff work");

    const [copy] = await ContentVersion.find({ module: "customized", targetId: p._id }).lean();
    assert.equal(copy.snapshot.description, "old");

    await restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) });
    live = await reload(p._id);
    assert.equal(live.description, "old");
    assert.equal(live.pendingUpdates.data.description, "staff work");
  });

  test("staff without approve: content change waits for approval", async () => {
    const p = await make({ description: "old" });
    const { update } = await saveAndSchedule({ module: "customized", targetId: p._id, data: { description: "x" }, runAt: min(10), actor: actor(scheduler), now: T0 });
    assert.equal(update.state, "awaiting_approval");
    await runScheduleTick({ now: min(10) });
    assert.equal((await reload(p._id)).description, "old");
  });

  test("Save & schedule + also publish for a draft", async () => {
    const p = await make({ description: "old" });
    const r = await saveAndSchedule({ module: "customized", targetId: p._id, data: { description: "launch" }, runAt: min(10), publishToo: true, actor: actor(admin), now: T0 });
    assert.ok(r.publish);
    await runScheduleTick({ now: min(10) });
    await runScheduleTick({ now: min(11) });
    const live = await reload(p._id);
    assert.equal(live.description, "launch");
    assert.equal(live.status, "published");
  });
});
