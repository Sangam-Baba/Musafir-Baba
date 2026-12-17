// Scheduled publishing: rules, edge cases and the job.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, makePackage, makeStaff, seedBasics, startDb } from "./helpers/db.js";
import { Package } from "../../src/models/Package.js";
import { AuditLog } from "../../src/models/AuditLog.js";
import { ScheduledAction } from "../../src/models/ScheduledAction.js";
import { ContentVersion } from "../../src/models/ContentVersion.js";
import { approvePackageUpdates, createPackage, deletePackage, rejectPackageUpdates } from "../../src/controllers/package.controller.js";
import {
  approveSchedule,
  cancelSchedule,
  createSchedule,
  getSchedule,
  listSchedules,
  rescheduleSchedule,
  saveAndSchedule,
  scheduleCounts,
} from "../../src/schedules/schedule.service.js";
import { runDue, runScheduleTick } from "../../src/schedules/runner.js";
import { packageAdapter } from "../../src/schedules/adapters/package.adapter.js";

const T0 = new Date("2027-01-10T04:30:00Z"); // 10:00 IST
const min = (n) => new Date(T0.getTime() + n * 60_000);

let db;
let basics;
let admin;
let staffA;
let staffB;
let scheduler;
let approver;
let plain;
const actor = (s) => ({ id: s._id, name: s.name, role: s.role, permissions: s.permissions });

before(async () => {
  db = await startDb();
  await ScheduledAction.init();
});
after(async () => db.stop());
beforeEach(async () => {
  await clearDb();
  basics = await seedBasics();
  admin = await makeStaff({ role: "admin" });
  // Approvers who can also schedule.
  staffA = await makeStaff({ permissions: ["holidays", "holidays-approve", "scheduling"] });
  staffB = await makeStaff({ permissions: ["holidays", "holidays-approve", "scheduling"] });
  // Can schedule but can't approve package changes.
  scheduler = await makeStaff({ permissions: ["holidays", "scheduling"] });
  // Approver without the Scheduling permission.
  approver = await makeStaff({ permissions: ["holidays", "holidays-approve"] });
  // Package access only.
  plain = await makeStaff({ permissions: ["holidays"] });
});

const reload = (id) => Package.findById(id).lean();
const sched = (id) => ScheduledAction.findById(id).lean();
const waitForAudit = () => new Promise((r) => setTimeout(r, 150));
const pending = (data, at = new Date("2027-01-01T00:00:00Z")) => ({ data, updatedBy: "Staff", updatedAt: at });

describe("creating schedules", () => {
  test("refuses times in the past or less than 2 minutes away", async () => {
    const pkg = await makePackage(basics);
    await assert.rejects(createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(-5), actor: actor(admin), now: T0 }), /at least 2 minutes/);
    await assert.rejects(createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(1), actor: actor(admin), now: T0 }), /at least 2 minutes/);
  });

  test("one active publish per package", async () => {
    const pkg = await makePackage(basics);
    await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 });
    await assert.rejects(createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(20), actor: actor(admin), now: T0 }), (e) => e.status === 409);
  });

  test("a live package with no waiting changes has nothing to publish", async () => {
    const pkg = await makePackage(basics, { status: "published" });
    await assert.rejects(createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 }), /nothing to publish/);
  });

  test("unpublish of a draft needs an earlier scheduled publish", async () => {
    const pkg = await makePackage(basics);
    await assert.rejects(createSchedule({ module: "package", targetId: pkg._id, action: "unpublish", runAt: min(60), actor: actor(admin), now: T0 }), /nothing to unpublish/);
    const pub = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 });
    await assert.rejects(createSchedule({ module: "package", targetId: pkg._id, action: "unpublish", runAt: min(5), actor: actor(admin), now: T0 }), /after the scheduled publish/);
    const un = await createSchedule({ module: "package", targetId: pkg._id, action: "unpublish", runAt: min(60), actor: actor(admin), now: T0 });
    assert.equal(String(un.linkedPublishId), String(pub._id));
  });
});

describe("running schedules", () => {
  test("publishes a draft at its time, records history and the audit log", async () => {
    const pkg = await makePackage(basics);
    const s = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(staffA), now: T0 });

    await runScheduleTick({ now: min(9) });
    assert.equal((await reload(pkg._id)).status, "draft", "nothing happens early");

    await runScheduleTick({ now: min(10) });
    assert.equal((await reload(pkg._id)).status, "published");
    const done = await sched(s._id);
    assert.equal(done.state, "done");
    assert.equal(done.active, false);
    assert.deepEqual(done.history.map((h) => h.event), ["created", "published"]);

    await waitForAudit();
    const logs = await AuditLog.find({ entityId: pkg._id }).lean();
    assert.equal(logs.length, 1);
    assert.equal(logs[0].actionType, "STATUS_CHANGE");
    assert.match(logs[0].userName, /System \(scheduled by /);
    assert.equal(String(logs[0].userId), String(staffA._id));
  });

  test("publish with waiting changes applies them; unpublish keeps later waiting edits", async () => {
    const pkg = await makePackage(basics, { status: "published", description: "old", pendingUpdates: pending({ description: "new" }) });
    await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 });
    await createSchedule({ module: "package", targetId: pkg._id, action: "unpublish", runAt: min(60), actor: actor(admin), now: T0 });

    await runScheduleTick({ now: min(10) });
    let p = await reload(pkg._id);
    assert.equal(p.description, "new");
    assert.equal(p.status, "published");
    assert.equal(p.pendingUpdates, null);

    await Package.updateOne({ _id: pkg._id }, { pendingUpdates: pending({ description: "later edit" }, min(20)) });
    await runScheduleTick({ now: min(60) });
    p = await reload(pkg._id);
    assert.equal(p.status, "draft");
    assert.equal(p.description, "new");
    assert.equal(p.pendingUpdates.data.description, "later edit", "waiting edit stays in the approval queue");
  });

  test("cancelling a publish-changes schedule leaves the live package and the waiting edit as they were", async () => {
    const pkg = await makePackage(basics, { status: "published", description: "old", pendingUpdates: pending({ description: "new" }) });
    const s = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 });
    await cancelSchedule({ id: s._id, actor: actor(admin), reason: "not ready", now: min(1) });
    await runScheduleTick({ now: min(10) });
    const p = await reload(pkg._id);
    assert.equal(p.status, "published");
    assert.equal(p.description, "old");
    assert.equal(p.pendingUpdates.data.description, "new");
    assert.equal((await sched(s._id)).state, "cancelled");
  });

  test("cancelling a publish also cancels the unpublish that depended on it", async () => {
    const pkg = await makePackage(basics);
    const pub = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 });
    const un = await createSchedule({ module: "package", targetId: pkg._id, action: "unpublish", runAt: min(60), actor: actor(admin), now: T0 });
    await cancelSchedule({ id: pub._id, actor: actor(admin), now: min(1) });
    assert.equal((await sched(un._id)).state, "cancelled");
  });
});

describe("manual changes and other edge cases", () => {
  test("published by hand before the time → auto-cancelled, package untouched", async () => {
    const pkg = await makePackage(basics);
    const s = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 });
    await approvePackageUpdates({ params: { id: String(pkg._id) }, body: { publish: true } }, fakeRes());
    await runScheduleTick({ now: min(2) });
    const after = await sched(s._id);
    assert.equal(after.state, "cancelled");
    assert.match(after.reason, /published by hand/);
  });

  test("staff edit after a plain publish was scheduled → held; rejecting it resumes the schedule", async () => {
    const pkg = await makePackage(basics);
    const s = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 });
    await Package.updateOne({ _id: pkg._id }, { pendingUpdates: pending({ description: "sneaky" }, min(1)) });
    await runScheduleTick({ now: min(2) });
    assert.equal((await sched(s._id)).state, "held");

    await runScheduleTick({ now: min(10) });
    assert.equal((await reload(pkg._id)).status, "draft", "held schedules never run");

    await rejectPackageUpdates({ params: { id: String(pkg._id) } }, fakeRes());
    await runScheduleTick({ now: min(11) });
    // resumed in the sweep, then ran in the same tick (its time had passed)
    const done = await sched(s._id);
    assert.equal(done.state, "done");
    assert.deepEqual(done.history.map((h) => h.event), ["created", "held", "resumed", "published"]);
    assert.equal((await reload(pkg._id)).description, undefined);
  });

  test("waiting changes edited after scheduling → held; rescheduling confirms the new version", async () => {
    const pkg = await makePackage(basics, { pendingUpdates: pending({ description: "v1" }) });
    const s = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 });
    await Package.updateOne({ _id: pkg._id }, { pendingUpdates: pending({ description: "v2" }, min(1)) });
    await runScheduleTick({ now: min(10) });
    assert.equal((await sched(s._id)).state, "held");
    assert.equal((await reload(pkg._id)).status, "draft");

    await rescheduleSchedule({ id: s._id, runAt: min(20), actor: actor(admin), now: min(15) });
    await runScheduleTick({ now: min(20) });
    const p = await reload(pkg._id);
    assert.equal(p.status, "published");
    assert.equal(p.description, "v2");
  });

  test("waiting changes approved by hand before the time → auto-cancelled", async () => {
    const pkg = await makePackage(basics, { pendingUpdates: pending({ description: "v1" }) });
    const s = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 });
    await approvePackageUpdates({ params: { id: String(pkg._id) }, body: {} }, fakeRes());
    await runScheduleTick({ now: min(10) });
    assert.equal((await sched(s._id)).state, "cancelled");
    assert.equal((await reload(pkg._id)).status, "draft", "plain Approve kept it draft and the schedule did not publish");
  });

  test("deleted package → schedule cancelled, job does not crash", async () => {
    const pkg = await makePackage(basics);
    const s = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 });
    await deletePackage({ params: { id: String(pkg._id) } }, fakeRes());
    await runScheduleTick({ now: min(10) });
    const after = await sched(s._id);
    assert.equal(after.state, "cancelled");
    assert.match(after.reason, /deleted/);
  });

  test("server down past both publish and unpublish → both skipped, package stays draft", async () => {
    const pkg = await makePackage(basics);
    const pub = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 });
    const un = await createSchedule({ module: "package", targetId: pkg._id, action: "unpublish", runAt: min(60), actor: actor(admin), now: T0 });
    await runScheduleTick({ now: min(120) });
    assert.equal((await sched(pub._id)).state, "skipped");
    assert.equal((await sched(un._id)).state, "skipped");
    assert.equal((await reload(pkg._id)).status, "draft");
  });

  test("publish still held when its unpublish time comes → both skipped", async () => {
    const pkg = await makePackage(basics);
    const pub = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 });
    const un = await createSchedule({ module: "package", targetId: pkg._id, action: "unpublish", runAt: min(60), actor: actor(admin), now: T0 });
    await Package.updateOne({ _id: pkg._id }, { pendingUpdates: pending({ description: "staff" }, min(1)) });
    await runScheduleTick({ now: min(5) });
    assert.equal((await sched(pub._id)).state, "held");
    await runScheduleTick({ now: min(60) });
    assert.equal((await sched(un._id)).state, "skipped");
    assert.equal((await sched(pub._id)).state, "skipped");
    assert.equal((await reload(pkg._id)).status, "draft");
  });

  test("two servers ticking at the same moment publish once", async () => {
    const pkg = await makePackage(basics);
    const s = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 });
    await Promise.all([runDue(min(10), "server-1"), runDue(min(10), "server-2")]);
    const done = await sched(s._id);
    assert.equal(done.history.filter((h) => h.event === "published").length, 1);
    await waitForAudit();
    assert.equal(await AuditLog.countDocuments({ entityId: pkg._id }), 1);
  });

  test("errors are retried with backoff, then marked failed after 3 attempts", async () => {
    const pkg = await makePackage(basics);
    const s = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 });
    const original = packageAdapter.publish;
    packageAdapter.publish = async () => {
      throw new Error("database hiccup");
    };
    try {
      await runDue(min(10), "w");
      assert.equal((await sched(s._id)).state, "pending");
      await runDue(min(11), "w"); // still backing off (2 min)
      assert.equal((await sched(s._id)).attempts, 1);
      await runDue(min(12), "w");
      await runDue(min(16), "w");
      const failed = await sched(s._id);
      assert.equal(failed.state, "failed");
      assert.match(failed.reason, /database hiccup/);
      assert.equal(failed.history.filter((h) => h.event === "attempt-failed").length, 2);
    } finally {
      packageAdapter.publish = original;
    }
    assert.equal((await reload(pkg._id)).status, "draft");
  });

  test("a run that crashed mid-way is picked up again after its lock expires", async () => {
    const pkg = await makePackage(basics);
    const s = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 });
    await ScheduledAction.updateOne({ _id: s._id }, { lockedBy: "dead-server", lockedUntil: min(15), attempts: 1 });
    await runDue(min(12), "w");
    assert.equal((await reload(pkg._id)).status, "draft", "still locked by the crashed server");
    await runDue(min(15), "w");
    assert.equal((await reload(pkg._id)).status, "published");
  });
});

describe("who can change what", () => {
  test("staff can cancel their own schedule but not someone else's; admins can cancel any", async () => {
    const p1 = await makePackage(basics);
    const p2 = await makePackage(basics);
    const s1 = await createSchedule({ module: "package", targetId: p1._id, action: "publish", runAt: min(10), actor: actor(staffA), now: T0 });
    const s2 = await createSchedule({ module: "package", targetId: p2._id, action: "publish", runAt: min(10), actor: actor(staffA), now: T0 });
    await assert.rejects(cancelSchedule({ id: s1._id, actor: actor(staffB), now: min(1) }), (e) => e.status === 403);
    await cancelSchedule({ id: s1._id, actor: actor(staffA), now: min(1) });
    await cancelSchedule({ id: s2._id, actor: actor(admin), now: min(1) });
    assert.equal((await sched(s1._id)).cancelledBy.name, staffA.name);
    assert.equal((await sched(s2._id)).cancelledBy.name, admin.name);
  });
});

describe("Scheduling permission and approval (Stage 1)", () => {
  test("only admins and staff with Scheduling can create schedules", async () => {
    const pkg = await makePackage(basics);
    for (const who of [approver, plain]) {
      await assert.rejects(
        createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(who), now: T0 }),
        (e) => e.status === 403
      );
    }
    const s = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(admin), now: T0 });
    assert.equal(s.state, "pending");
    assert.equal(s.createdBy.permissions, undefined, "permissions are never stored");
  });

  test("staff who can't approve package changes: schedule waits for approval and never runs until approved", async () => {
    const pkg = await makePackage(basics);
    const s = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(scheduler), now: T0 });
    assert.equal(s.state, "awaiting_approval");
    await runScheduleTick({ now: min(10) });
    assert.equal((await reload(pkg._id)).status, "draft");
    assert.equal((await sched(s._id)).state, "awaiting_approval");

    // the scheduler can't approve their own; an approver without Scheduling can
    await assert.rejects(approveSchedule({ id: s._id, actor: actor(scheduler), now: min(11) }), (e) => e.status === 403);
    await assert.rejects(approveSchedule({ id: s._id, actor: actor(approver), now: min(11) }), /Pick a new time/);
    const ok = await approveSchedule({ id: s._id, runAt: min(20), actor: actor(approver), now: min(11) });
    assert.equal(ok.state, "pending");
    assert.equal(ok.approvedBy.name, approver.name);

    await runScheduleTick({ now: min(20) });
    assert.equal((await reload(pkg._id)).status, "published");
    assert.deepEqual((await sched(s._id)).history.map((h) => h.event), ["created", "approved", "published"]);
  });

  test("staff with approve permission (or admins) need no approval", async () => {
    const pkg = await makePackage(basics);
    const s = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(staffA), now: T0 });
    assert.equal(s.state, "pending");
  });

  test("an approver can reject a schedule awaiting approval; others can't touch it", async () => {
    const pkg = await makePackage(basics);
    const s = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(scheduler), now: T0 });
    await assert.rejects(cancelSchedule({ id: s._id, actor: actor(plain), now: min(1) }), (e) => e.status === 403);
    await cancelSchedule({ id: s._id, actor: actor(approver), reason: "not this week", now: min(1) });
    const after = await sched(s._id);
    assert.equal(after.state, "cancelled");
    assert.equal(after.history.at(-1).event, "rejected");
    assert.equal((await reload(pkg._id)).status, "draft");
  });

  test("rescheduling an approved schedule by someone who needs approval sends it back for approval", async () => {
    const pkg = await makePackage(basics);
    const s = await createSchedule({ module: "package", targetId: pkg._id, action: "publish", runAt: min(10), actor: actor(scheduler), now: T0 });
    await approveSchedule({ id: s._id, actor: actor(admin), now: min(1) });
    const r = await rescheduleSchedule({ id: s._id, runAt: min(30), actor: actor(scheduler), now: min(2) });
    assert.equal(r.state, "awaiting_approval");
    assert.equal(r.approvedBy, null);
  });

  test("staff see only their own schedules, plus (approvers) ones awaiting approval; admins see all", async () => {
    const p1 = await makePackage(basics);
    const p2 = await makePackage(basics);
    const p3 = await makePackage(basics);
    const mineA = await createSchedule({ module: "package", targetId: p1._id, action: "publish", runAt: min(10), actor: actor(staffA), now: T0 });
    const ofB = await createSchedule({ module: "package", targetId: p2._id, action: "publish", runAt: min(10), actor: actor(staffB), now: T0 });
    const waiting = await createSchedule({ module: "package", targetId: p3._id, action: "publish", runAt: min(10), actor: actor(scheduler), now: T0 });

    const ids = async (who) => (await listSchedules({ actor: actor(who) })).items.map((s) => String(s._id)).sort();
    assert.deepEqual(await ids(staffA), [String(mineA._id), String(waiting._id)].sort(), "approver: own + awaiting");
    assert.deepEqual(await ids(scheduler), [String(waiting._id)], "non-approver: own only");
    assert.equal((await ids(admin)).length, 3);
    await assert.rejects(getSchedule(ofB._id, actor(staffA)), (e) => e.status === 404);
    const counts = await scheduleCounts(actor(scheduler));
    assert.equal(counts.awaiting_approval, 1);
    assert.equal(counts.pending, 0);
  });
});

describe("Create & schedule (existing create endpoint, then a schedule)", () => {
  const body = (extra = {}) => ({
    title: "Brand new trip",
    slug: `brand-new-${Math.random().toString(36).slice(2, 8)}`,
    destination: basics.destination._id,
    mainCategory: basics.category._id,
    duration: { days: 4, nights: 3 },
    batch: [basics.batchId],
    description: "fresh copy",
    status: "draft", // the button always sends draft
    ...extra,
  });

  test("admin: created as draft, goes live at the scheduled time", async () => {
    const res = fakeRes();
    await createPackage({ user: { sub: String(admin._id), role: "admin", name: admin.name }, body: body() }, res);
    assert.equal(res.statusCode, 201);
    const id = res.body.data._id;
    assert.equal((await reload(id)).status, "draft");

    await createSchedule({ module: "package", targetId: id, action: "publish", runAt: min(30), actor: actor(admin), now: T0 });
    await runScheduleTick({ now: min(29) });
    assert.equal((await reload(id)).status, "draft");
    await runScheduleTick({ now: min(30) });
    const p = await reload(id);
    assert.equal(p.status, "published");
    assert.equal(p.description, "fresh copy");
  });

  test("staff with approve permission: their new package is held for approval, then published by the schedule", async () => {
    const res = fakeRes();
    await createPackage({ user: { sub: String(staffA._id), role: "staff", name: staffA.name }, body: body() }, res);
    const id = res.body.data._id;
    const created = await reload(id);
    assert.equal(created.status, "draft");
    assert.ok(created.pendingUpdates, "existing behaviour: staff creations wait for approval");

    const s = await createSchedule({ module: "package", targetId: id, action: "publish", runAt: min(30), actor: actor(staffA), now: T0 });
    assert.equal(s.withChanges, true);
    await runScheduleTick({ now: min(30) });
    const p = await reload(id);
    assert.equal(p.status, "published");
    assert.equal(p.pendingUpdates, null);
    assert.equal(p.description, "fresh copy");
    assert.deepEqual(p.batch.map(String), [String(basics.batchId)]);
  });
});

describe("Scheduled content changes (Stage 2)", () => {
  // What an edit form would send: the live package as JSON (ids as strings…)
  // with some fields changed.
  const formOf = async (id, edits = {}) => ({ ...JSON.parse(JSON.stringify(await reload(id))), ...edits });
  const versionsOf = (id) => ContentVersion.find({ targetId: id }).sort({ savedAt: -1, _id: -1 }).lean();

  test("only the changed fields are stored; nothing changes until the time; then applied with a saved copy", async () => {
    const pkg = await makePackage(basics, { status: "published", description: "old", pendingUpdates: pending({ description: "staff work" }) });
    const { update } = await saveAndSchedule({
      module: "package",
      targetId: pkg._id,
      data: await formOf(pkg._id, { description: "scheduled copy", batch: [] }),
      runAt: min(30),
      actor: actor(admin),
      now: T0,
    });
    assert.deepEqual(update.changedFields, ["description"], "unchanged fields (and batch/status/pending) are not stored");
    assert.equal(update.baseValues.description, "old");

    await runScheduleTick({ now: min(29) });
    assert.equal((await reload(pkg._id)).description, "old");

    await runScheduleTick({ now: min(30) });
    const p = await reload(pkg._id);
    assert.equal(p.description, "scheduled copy");
    assert.equal(p.status, "published");
    assert.deepEqual(p.batch.map(String), [String(basics.batchId)], "batch untouched");
    assert.equal(p.pendingUpdates.data.description, "staff work", "waiting staff changes are not lost");

    const versions = await versionsOf(pkg._id);
    assert.equal(versions.length, 1);
    assert.equal(versions[0].snapshot.description, "old");
    assert.equal(versions[0].changedBy.name, admin.name);
    assert.deepEqual(versions[0].changedFields, ["description"]);

    await waitForAudit();
    const log = await AuditLog.findOne({ entityId: pkg._id, actionType: "UPDATE" }).lean();
    assert.match(log.description, /Scheduled content change applied \(description\)/);
  });

  test("two people schedule the same package: both apply in time order and neither undoes the other", async () => {
    const pkg = await makePackage(basics, { title: "Old title", description: "old desc" });
    // Both open the edit form now; A changes the title, B the description.
    const formA = await formOf(pkg._id, { title: "Title by A" });
    const formB = await formOf(pkg._id, { description: "desc by B" });
    await saveAndSchedule({ module: "package", targetId: pkg._id, data: formB, runAt: min(11), actor: actor(staffB), now: T0 });
    await saveAndSchedule({ module: "package", targetId: pkg._id, data: formA, runAt: min(5), actor: actor(staffA), now: T0 });

    await runScheduleTick({ now: min(5) });
    assert.equal((await reload(pkg._id)).title, "Title by A");
    await runScheduleTick({ now: min(11) });
    const p = await reload(pkg._id);
    assert.equal(p.title, "Title by A", "B's form still had the old title, but B didn't change it, so it stays");
    assert.equal(p.description, "desc by B");

    const versions = await versionsOf(pkg._id);
    assert.equal(versions.length, 2);
    assert.equal(versions[0].changedBy.name, staffB.name);
    assert.equal(versions[0].snapshot.title, "Title by A", "copy taken just before B's change");
    assert.equal(versions[1].snapshot.title, "Old title", "copy taken just before A's change");
  });

  test("both change the same field: the later one wins, the earlier result is kept as a copy", async () => {
    const pkg = await makePackage(basics, { title: "Original" });
    await saveAndSchedule({ module: "package", targetId: pkg._id, data: await formOf(pkg._id, { title: "First" }), runAt: min(5), actor: actor(admin), now: T0 });
    await saveAndSchedule({ module: "package", targetId: pkg._id, data: await formOf(pkg._id, { title: "Second" }), runAt: min(11), actor: actor(staffA), now: T0 });
    await runScheduleTick({ now: min(20) });
    assert.equal((await reload(pkg._id)).title, "Second");
    const versions = await versionsOf(pkg._id);
    assert.deepEqual(versions.map((v) => v.snapshot.title), ["First", "Original"]);
  });

  test("only the newest 10 copies are kept per item", async () => {
    const pkg = await makePackage(basics, { description: "v0" });
    for (let i = 1; i <= 12; i += 1) {
      await saveAndSchedule({ module: "package", targetId: pkg._id, data: { description: `v${i}` }, runAt: min(10 + i), actor: actor(admin), now: T0 });
    }
    await runScheduleTick({ now: min(60) });
    assert.equal((await reload(pkg._id)).description, "v12");
    const versions = await versionsOf(pkg._id);
    assert.equal(versions.length, 10);
    assert.equal(versions[0].snapshot.description, "v11");
    assert.equal(versions[9].snapshot.description, "v2");
  });

  test("nothing changed → refused; equal values in a different format don't count as changes", async () => {
    const pkg = await makePackage(basics, { highlights: ["a", "b"], maxPeople: 12 });
    await assert.rejects(
      saveAndSchedule({ module: "package", targetId: pkg._id, data: await formOf(pkg._id), runAt: min(10), actor: actor(admin), now: T0 }),
      /Nothing has changed/
    );
    const data = await formOf(pkg._id, { maxPeople: "12", subDestination: "", title: "New" });
    const { update } = await saveAndSchedule({ module: "package", targetId: pkg._id, data, runAt: min(10), actor: actor(admin), now: T0 });
    assert.deepEqual(update.changedFields, ["title"]);
  });

  test("'also publish' on a draft: changes applied first, then published", async () => {
    const pkg = await makePackage(basics, { description: "old" });
    const r = await saveAndSchedule({ module: "package", targetId: pkg._id, data: { description: "launch copy" }, runAt: min(10), publishToo: true, actor: actor(admin), now: T0 });
    assert.ok(r.publish);
    assert.equal(r.errors.length, 0);
    await runScheduleTick({ now: min(11) });
    const p = await reload(pkg._id);
    assert.equal(p.status, "published");
    assert.equal(p.description, "launch copy");
  });

  test("'also publish' is refused when staff changes wait for approval (the content change still stands)", async () => {
    const pkg = await makePackage(basics, { pendingUpdates: pending({ description: "staff" }) });
    const r = await saveAndSchedule({ module: "package", targetId: pkg._id, data: { maxPeople: 9 }, runAt: min(10), publishToo: true, actor: actor(admin), now: T0 });
    assert.ok(r.update);
    assert.equal(r.publish, null);
    assert.match(r.errors[0], /waiting for approval/);
  });

  test("staff who can't approve package changes: content change waits for approval", async () => {
    const pkg = await makePackage(basics);
    const { update } = await saveAndSchedule({ module: "package", targetId: pkg._id, data: { description: "x" }, runAt: min(10), actor: actor(scheduler), now: T0 });
    assert.equal(update.state, "awaiting_approval");
    await runScheduleTick({ now: min(10) });
    assert.equal((await reload(pkg._id)).description, undefined);
    assert.equal((await versionsOf(pkg._id)).length, 0);
  });

  test("a failed change leaves no copy behind; a deleted item cancels it", async () => {
    const pkg = await makePackage(basics);
    const { update } = await saveAndSchedule({ module: "package", targetId: pkg._id, data: { description: "x" }, runAt: min(10), actor: actor(admin), now: T0 });
    const original = packageAdapter.applyContent;
    packageAdapter.applyContent = async () => {
      throw new Error("write failed");
    };
    try {
      await runDue(min(10), "w");
    } finally {
      packageAdapter.applyContent = original;
    }
    assert.equal((await versionsOf(pkg._id)).length, 0);
    assert.equal((await sched(update._id)).state, "pending");

    await deletePackage({ params: { id: String(pkg._id) } }, fakeRes());
    await runScheduleTick({ now: min(20) });
    assert.equal((await sched(update._id)).state, "cancelled");
  });
});
