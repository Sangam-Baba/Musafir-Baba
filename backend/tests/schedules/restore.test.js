// Stage 2b: viewing saved copies and restoring them.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, makePackage, makeStaff, seedBasics, startDb, userOf } from "./helpers/db.js";
import { Package } from "../../src/models/Package.js";
import { ScheduledAction } from "../../src/models/ScheduledAction.js";
import { ContentVersion } from "../../src/models/ContentVersion.js";
import { ContentRestore } from "../../src/models/ContentRestore.js";
import { saveAndSchedule } from "../../src/schedules/schedule.service.js";
import { runScheduleTick } from "../../src/schedules/runner.js";
import { packageAdapter } from "../../src/schedules/adapters/package.adapter.js";
import { getVersionDetail, listRestores, listVersionSummaries, restoreVersion } from "../../src/schedules/restore.service.js";
import { restore as restoreHandler } from "../../src/schedules/schedule.controller.js";

const T0 = new Date("2027-01-10T04:30:00Z");
const min = (n) => new Date(T0.getTime() + n * 60_000);

let db;
let basics;
let admin;
let staffA;
let scheduler;
let approver;
const actor = (s) => ({ id: s._id, name: s.name, role: s.role, permissions: s.permissions, email: s.email });
const reload = (id) => Package.findById(id).lean();
const pending = (data) => ({ data, updatedBy: "Staff", updatedAt: new Date("2027-01-01T00:00:00Z") });

before(async () => {
  db = await startDb();
  await ScheduledAction.init();
});
after(async () => db.stop());
beforeEach(async () => {
  await clearDb();
  basics = await seedBasics();
  admin = await makeStaff({ role: "admin" });
  staffA = await makeStaff({ permissions: ["holidays", "holidays-approve", "scheduling"] });
  scheduler = await makeStaff({ permissions: ["holidays", "scheduling"] });
  approver = await makeStaff({ permissions: ["holidays", "holidays-approve"] });
});

// A published package whose description was changed by a schedule, leaving
// one saved copy with the old description.
async function packageWithCopy(extra = {}) {
  const pkg = await makePackage(basics, { status: "published", title: "Goa trip", description: "original", ...extra });
  await saveAndSchedule({ module: "package", targetId: pkg._id, data: { description: "changed", title: "Goa trip 2" }, runAt: min(10), actor: actor(admin), now: T0 });
  await runScheduleTick({ now: min(10) });
  const [copy] = await ContentVersion.find({ targetId: pkg._id }).lean();
  return { pkg, copy };
}

describe("saved copies", () => {
  test("list shows copies without their content and which fields a restore would change", async () => {
    const { pkg, copy } = await packageWithCopy();
    const res = await listVersionSummaries({ module: "package", targetId: pkg._id, actor: actor(staffA) });
    assert.equal(res.canRestore, true);
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].snapshot, undefined);
    assert.deepEqual(res.items[0].restoreFields.sort(), ["description", "title"]);

    const detail = await getVersionDetail({ versionId: copy._id, actor: actor(staffA) });
    const desc = detail.fields.find((f) => f.field === "description");
    assert.equal(desc.copy, "original");
    assert.equal(desc.live, "changed");
  });

  test("viewing needs Scheduling; restore flag false for schedulers without approve permission", async () => {
    const { pkg } = await packageWithCopy();
    await assert.rejects(listVersionSummaries({ module: "package", targetId: pkg._id, actor: actor(approver) }), (e) => e.status === 403);
    const res = await listVersionSummaries({ module: "package", targetId: pkg._id, actor: actor(scheduler) });
    assert.equal(res.canRestore, false);
  });
});

describe("restoring", () => {
  test("puts the copy back, keeps status / batch / waiting changes, saves a backup and records it", async () => {
    const { pkg, copy } = await packageWithCopy({ pendingUpdates: pending({ description: "staff work" }) });
    const r = await restoreVersion({ versionId: copy._id, email: staffA.email, note: "wrong text", actor: actor(staffA), meta: { ipAddress: "1.2.3.4" }, now: min(20) });

    const p = await reload(pkg._id);
    assert.equal(p.description, "original");
    assert.equal(p.title, "Goa trip");
    assert.equal(p.status, "published");
    assert.deepEqual(p.batch.map(String), [String(basics.batchId)]);
    assert.equal(p.pendingUpdates.data.description, "staff work");

    const backup = await ContentVersion.findById(r.restore.backupVersionId).lean();
    assert.equal(backup.kind, "before-restore");
    assert.equal(backup.snapshot.description, "changed");
    assert.equal(backup.changedBy.name, staffA.name);

    const records = await listRestores({ module: "package", targetId: pkg._id, actor: actor(staffA) });
    assert.equal(records.length, 1);
    assert.equal(records[0].confirmedEmail, staffA.email.toLowerCase());
    assert.equal(records[0].restoredBy.name, staffA.name);
    assert.equal(String(records[0].versionId), String(copy._id));
    assert.equal(records[0].ipAddress, "1.2.3.4");
    assert.equal(records[0].note, "wrong text");
    assert.deepEqual(records[0].changedFields.sort(), ["description", "title"]);

    // The restore can itself be undone with the backup.
    await restoreVersion({ versionId: backup._id, email: admin.email, actor: actor(admin), now: min(21) });
    assert.equal((await reload(pkg._id)).description, "changed");
    assert.equal(await ContentRestore.countDocuments({ targetId: pkg._id }), 2);
  });

  test("the typed email must be the signed-in account's (case and spaces ignored)", async () => {
    const { pkg, copy } = await packageWithCopy();
    await assert.rejects(restoreVersion({ versionId: copy._id, email: "", actor: actor(staffA) }), /Type your sign-in email/);
    await assert.rejects(restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(staffA) }), /doesn't match/);
    assert.equal((await reload(pkg._id)).description, "changed");
    assert.equal(await ContentVersion.countDocuments({ targetId: pkg._id }), 1, "no backup copy left behind");
    assert.equal(await ContentRestore.countDocuments(), 0);

    await restoreVersion({ versionId: copy._id, email: `  ${staffA.email.toUpperCase()} `, actor: actor(staffA) });
    assert.equal((await reload(pkg._id)).description, "original");
  });

  test("who may restore: admins, and staff with Scheduling + Approve package changes", async () => {
    const { copy } = await packageWithCopy();
    await assert.rejects(restoreVersion({ versionId: copy._id, email: scheduler.email, actor: actor(scheduler) }), (e) => e.status === 403);
    await assert.rejects(restoreVersion({ versionId: copy._id, email: approver.email, actor: actor(approver) }), (e) => e.status === 403);
    await restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) });
  });

  test("nothing to restore when the live content already matches", async () => {
    const { copy } = await packageWithCopy();
    await restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) });
    await assert.rejects(restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) }), /already matches/);
  });

  test("a deleted package or a missing copy is refused", async () => {
    const { pkg, copy } = await packageWithCopy();
    await assert.rejects(restoreVersion({ versionId: "000000000000000000000000", email: admin.email, actor: actor(admin) }), (e) => e.status === 404);
    await Package.deleteOne({ _id: pkg._id });
    await assert.rejects(restoreVersion({ versionId: copy._id, email: admin.email, actor: actor(admin) }), /deleted/);
  });

  test("an edit made after the package was read is never overwritten", async () => {
    const { pkg } = await packageWithCopy();
    const stale = (await reload(pkg._id)).updatedAt;
    await new Promise((r) => setTimeout(r, 5));
    await Package.updateOne({ _id: pkg._id }, { description: "someone edited" });
    const out = await packageAdapter.restoreContent({ targetId: pkg._id, changes: { description: "original" }, expectUpdatedAt: stale });
    assert.equal(out, null);
    assert.equal((await reload(pkg._id)).description, "someone edited");
  });
});

describe("restore endpoint", () => {
  test("reads the email from the database, writes an Audit Log entry saying it was a restore", async () => {
    const { pkg, copy } = await packageWithCopy();
    const logged = [];
    const req = {
      user: userOf(staffA),
      params: { versionId: String(copy._id) },
      body: { email: staffA.email },
      headers: { "user-agent": "test-agent" },
      socket: { remoteAddress: "9.9.9.9" },
      logAction: (p) => logged.push(p),
    };
    const res = fakeRes();
    await restoreHandler(req, res);
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal((await reload(pkg._id)).description, "original");
    assert.equal(logged.length, 1);
    assert.equal(logged[0].actionType, "OTHER");
    assert.match(logged[0].description, /Restored a saved copy/);
    assert.equal(logged[0].oldValue.description, "changed");
    assert.equal(logged[0].newValue.description, "original");
    const rec = await ContentRestore.findOne().lean();
    assert.equal(rec.userAgent, "test-agent");
  });

  test("a wrong email answers 400 and changes nothing", async () => {
    const { pkg, copy } = await packageWithCopy();
    const res = fakeRes();
    await restoreHandler({ user: userOf(staffA), params: { versionId: String(copy._id) }, body: { email: "someone@else.com" }, headers: {}, logAction: () => {} }, res);
    assert.equal(res.statusCode, 400);
    assert.equal((await reload(pkg._id)).description, "changed");
  });
});
