// Stage 5 safety net: how the EXISTING customized-package actions behave
// today, plus the parity check that the job's publish = "Approve".
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, makeStaff, seedBasics, startDb, userOf } from "./helpers/db.js";
import { CustomizedTourPackage } from "../../src/models/CustomizedTourPackage.js";
import {
  approveCustomizedTourUpdates,
  createCustomizedTourPackage,
  rejectCustomizedTourUpdates,
  updateCustomizedTourPackage,
} from "../../src/controllers/customizedTourPackage.controller.js";
import { customizedAdapter } from "../../src/schedules/adapters/customized.adapter.js";

let db;
let basics;
before(async () => {
  db = await startDb();
  await CustomizedTourPackage.init();
});
after(async () => db.stop());
beforeEach(async () => {
  await clearDb();
  basics = await seedBasics();
});

let n = 0;
export const makeCustomized = (basicsArg, over = {}) => {
  n += 1;
  return CustomizedTourPackage.create({
    title: `Custom ${n}`,
    slug: `custom-${n}`,
    destination: basicsArg.destination._id,
    plans: [{ title: "Std", include: "x", price: 100 }],
    status: "draft",
    ...over,
  });
};
const body = (over = {}) => ({ title: "Spiti", slug: "spiti", destination: String(basics.destination._id), plans: [{ title: "Std", include: "x", price: 100 }], ...over });
const strip = (d) => {
  // ids of nested list entries (plans…) differ per document by design
  const { _id, __v, createdAt, updatedAt, ...rest } = JSON.parse(JSON.stringify(d), (k, v) => (k === "_id" && typeof v === "string" ? undefined : v));
  return rest;
};

describe("customized packages (existing behaviour)", () => {
  test("admin create keeps the chosen status, no waiting changes", async () => {
    const admin = await makeStaff({ role: "admin" });
    const r = fakeRes();
    await createCustomizedTourPackage({ user: userOf(admin), body: body({ status: "published" }) }, r);
    assert.equal(r.statusCode, 201);
    assert.equal(r.body.data.status, "published");
    assert.ok(!r.body.data.pendingUpdates);
  });

  test("staff create is forced to draft with everything as waiting changes", async () => {
    const staff = await makeStaff({ permissions: ["customized-tour-package"] });
    const r = fakeRes();
    await createCustomizedTourPackage({ user: userOf(staff), body: body({ status: "published" }) }, r);
    assert.equal(r.body.data.status, "draft");
    assert.equal(r.body.data.pendingUpdates.data.title, "Spiti");
  });

  test("editing a published one (even as admin) only saves waiting changes", async () => {
    const admin = await makeStaff({ role: "admin" });
    const p = await makeCustomized(basics, { status: "published", title: "Old" });
    const r = fakeRes();
    await updateCustomizedTourPackage({ user: userOf(admin), params: { id: String(p._id) }, body: { title: "New" } }, r);
    const live = await CustomizedTourPackage.findById(p._id).lean();
    assert.equal(live.title, "Old");
    assert.equal(live.pendingUpdates.data.title, "New");
  });

  test("editing a draft writes directly (and can publish it)", async () => {
    const admin = await makeStaff({ role: "admin" });
    const p = await makeCustomized(basics);
    await updateCustomizedTourPackage({ user: userOf(admin), params: { id: String(p._id) }, body: { title: "Direct", status: "published" } }, fakeRes());
    const live = await CustomizedTourPackage.findById(p._id).lean();
    assert.equal(live.title, "Direct");
    assert.equal(live.status, "published");
  });

  test("approve needs waiting changes; applies them and publishes; reject clears them", async () => {
    const p = await makeCustomized(basics);
    let r = fakeRes();
    await approveCustomizedTourUpdates({ params: { id: String(p._id) } }, r);
    assert.equal(r.statusCode, 400);

    await CustomizedTourPackage.updateOne({ _id: p._id }, { pendingUpdates: { data: { title: "Approved title" }, updatedBy: "S", updatedAt: new Date() } });
    r = fakeRes();
    await approveCustomizedTourUpdates({ params: { id: String(p._id) } }, r);
    const live = await CustomizedTourPackage.findById(p._id).lean();
    assert.equal(live.title, "Approved title");
    assert.equal(live.status, "published");
    assert.equal(live.pendingUpdates, null);

    await CustomizedTourPackage.updateOne({ _id: p._id }, { pendingUpdates: { data: { title: "X" }, updatedBy: "S", updatedAt: new Date() } });
    await rejectCustomizedTourUpdates({ params: { id: String(p._id) } }, fakeRes());
    assert.equal((await CustomizedTourPackage.findById(p._id).lean()).pendingUpdates, undefined);
  });
});

describe("parity: scheduled publish = Approve", () => {
  for (const [name, start] of [
    ["draft with waiting changes", { status: "draft" }],
    ["published with waiting changes", { status: "published" }],
    ["waiting changes without author", { status: "draft", noAuthor: true }],
  ]) {
    test(name, async () => {
      const pending = (at, k) => ({
        data: { title: `Pending title ${k}`, slug: `pending-slug-${k}`, description: "pending desc", ...(start.noAuthor ? {} : { author: String(basics.author._id) }) },
        updatedBy: "Staff",
        updatedAt: at,
      });
      const at = new Date("2027-01-01T00:00:00Z");
      const a = await makeCustomized(basics, { status: start.status, pendingUpdates: pending(at, "a") });
      const b = await makeCustomized(basics, { status: start.status, pendingUpdates: pending(at, "b") });

      await approveCustomizedTourUpdates({ params: { id: String(a._id) } }, fakeRes());
      const res = await customizedAdapter.publish({ targetId: b._id, expected: { status: start.status, pendingAt: at } });
      assert.ok(res, "publish ran");

      // Same result apart from the fields that differ by design (a vs b).
      const same = (d) => {
        const { title, slug, canonicalUrl, ...rest } = strip(d);
        return { ...rest, titleKind: title.replace(/ [ab]$/, ""), slugKind: slug.replace(/-[ab]$/, ""), canonicalKind: String(canonicalUrl).replace(/-[ab]$/, "") };
      };
      const viaApprove = same(await CustomizedTourPackage.findById(a._id).lean());
      const viaJob = same(res.after);
      assert.deepEqual(viaJob, viaApprove);
      assert.equal(viaJob.titleKind, "Pending title");
      assert.equal(viaJob.status, "published");
    });
  }

  test("a write whose condition no longer holds returns null instead of throwing", async () => {
    const p = await makeCustomized(basics, { status: "published" });
    const res = await customizedAdapter.publish({ targetId: p._id, expected: { status: "draft", pendingAt: null } });
    assert.equal(res, null);
    assert.equal((await CustomizedTourPackage.findById(p._id).lean()).status, "published");
  });
});
