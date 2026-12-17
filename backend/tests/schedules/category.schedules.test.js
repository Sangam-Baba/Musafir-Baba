// Stage 4: scheduled Activate / Deactivate for categories.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, makePackage, makeStaff, seedBasics, startDb } from "./helpers/db.js";
import { Category } from "../../src/models/Category.js";
import { NavMenuItem } from "../../src/models/navMenu.js";
import { AuditLog } from "../../src/models/AuditLog.js";
import { ScheduledAction } from "../../src/models/ScheduledAction.js";
import { cancelSchedule, createSchedule, rescheduleSchedule } from "../../src/schedules/schedule.service.js";
import { runScheduleTick } from "../../src/schedules/runner.js";
import { updateCategory } from "../../src/controllers/category.controller.js";

const T0 = new Date("2027-01-10T04:30:00Z");
const min = (n) => new Date(T0.getTime() + n * 60_000);

let db;
let admin;
let scheduler;
const actor = (s) => ({ id: s._id, name: s.name, role: s.role, permissions: s.permissions });
const reload = (id) => Category.findById(id).lean();
const sched = (id) => ScheduledAction.findById(id).lean();
let n = 0;
const make = (over = {}) => {
  n += 1;
  return Category.create({ name: `Cat ${n}`, slug: `cat-${n}`, ...over });
};
const schedule = (c, action, at, who = admin) => createSchedule({ module: "category", targetId: c._id, action, runAt: at, actor: actor(who), now: T0 });

before(async () => {
  db = await startDb();
  await ScheduledAction.init();
});
after(async () => db.stop());
beforeEach(async () => {
  await clearDb();
  admin = await makeStaff({ role: "admin" });
  scheduler = await makeStaff({ permissions: ["scheduling", "category"] });
});

describe("category activate / deactivate", () => {
  test("activates an inactive category at its time, deactivates later; Activate wording; logged", async () => {
    const c = await make({ isActive: false });
    const on = await schedule(c, "publish", min(10));
    const off = await schedule(c, "unpublish", min(60));
    assert.match(on.history[0].note, /^Activate at/);
    assert.match(off.history[0].note, /^Deactivate at/);

    await runScheduleTick({ now: min(9) });
    assert.equal((await reload(c._id)).isActive, false);
    await runScheduleTick({ now: min(10) });
    assert.equal((await reload(c._id)).isActive, true);
    assert.match((await sched(on._id)).history.at(-1).note, /^Activated\./);

    await runScheduleTick({ now: min(60) });
    const after = await reload(c._id);
    assert.equal(after.isActive, false);
    assert.equal(after.slug, c.slug, "slug unchanged");
    assert.match((await sched(off._id)).history.at(-1).note, /^Deactivated/);

    await new Promise((r) => setTimeout(r, 150));
    const logs = await AuditLog.find({ entityId: c._id, actionType: "STATUS_CHANGE" }).lean();
    assert.equal(logs.length, 2);
    assert.equal(logs[0].moduleName, "Category");
  });

  test("staff with Scheduling can schedule categories (no approval step)", async () => {
    const c = await make({ isActive: false });
    const on = await schedule(c, "publish", min(10), scheduler);
    assert.equal(on.state, "pending");
    const moved = await rescheduleSchedule({ id: on._id, runAt: min(20), actor: actor(scheduler), now: T0 });
    assert.equal(new Date(moved.runAt).getTime(), min(20).getTime());
  });

  test("staff without Scheduling can't", async () => {
    const plain = await makeStaff({ permissions: ["category"] });
    const c = await make({ isActive: false });
    await assert.rejects(schedule(c, "publish", min(10), plain), (e) => e.status === 403);
  });

  test("already active: nothing to activate", async () => {
    const c = await make();
    await assert.rejects(schedule(c, "publish", min(10)), /already active, so there is nothing to activate/);
  });

  test("inactive with no scheduled activate: nothing to deactivate", async () => {
    const c = await make({ isActive: false });
    await assert.rejects(schedule(c, "unpublish", min(10)), /inactive with no scheduled activate, so there is nothing to deactivate/);
  });

  test("activated by hand before the time: cancels itself", async () => {
    const c = await make({ isActive: false });
    const on = await schedule(c, "publish", min(10));
    const r = fakeRes();
    await updateCategory({ params: { slug: c.slug }, body: { isActive: true } }, r);
    await runScheduleTick({ now: min(10) });
    const s = await sched(on._id);
    assert.equal(s.state, "cancelled");
    assert.match(s.reason, /activated by hand/);
  });

  test("deactivated by hand before a scheduled deactivate: cancels itself", async () => {
    const c = await make();
    const off = await schedule(c, "unpublish", min(10));
    await updateCategory({ params: { slug: c.slug }, body: { isActive: false } }, fakeRes());
    await runScheduleTick({ now: min(10) });
    const s = await sched(off._id);
    assert.equal(s.state, "cancelled");
    assert.match(s.reason, /category is already inactive \(deactivated by hand/);
  });

  test("cancelling leaves the category as it is", async () => {
    const c = await make();
    const off = await schedule(c, "unpublish", min(10));
    await cancelSchedule({ id: off._id, actor: actor(admin), now: T0 });
    await runScheduleTick({ now: min(10) });
    assert.equal((await reload(c._id)).isActive, true);
  });

  test("both times passed before it ran: skipped with category wording", async () => {
    const c = await make({ isActive: false });
    const on = await schedule(c, "publish", min(10));
    await schedule(c, "unpublish", min(20));
    await runScheduleTick({ now: min(30) });
    assert.equal((await reload(c._id)).isActive, false);
    assert.match((await sched(on._id)).reason, /^Not activated: its deactivate time/);
  });
});

describe("deactivation warnings (never block)", () => {
  test("lists live packages using it and navbar links to it", async () => {
    const basics = await seedBasics();
    const c = basics.category;
    await Category.updateOne({ _id: c._id }, { isActive: true });
    await makePackage(basics, { status: "published" });
    await makePackage(basics, { status: "draft" });
    await NavMenuItem.create({
      label: "Holidays",
      href: "/holidays",
      columns: [{ heading: "Themes", links: [{ label: "This one", href: `https://musafirbaba.com/holidays/${c.slug}` }] }],
    });
    await NavMenuItem.create({ label: "Other", href: `/holidays/${c.slug}-extra` });

    const off = await schedule(c, "unpublish", min(10));
    assert.equal(off.state, "pending");
    assert.equal(off.warnings.length, 2, JSON.stringify(off.warnings));
    assert.match(off.warnings[0], /^1 live package has it as the main category/);
    assert.match(off.warnings[1], /navbar links to it \(in: Holidays\)/);
  });

  test("activating gives no warnings", async () => {
    const c = await make({ isActive: false });
    const on = await schedule(c, "publish", min(10));
    assert.equal(on.warnings, undefined);
  });
});
