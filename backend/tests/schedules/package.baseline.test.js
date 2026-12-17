// Phase 0 safety net: records how the EXISTING package actions behave today.
// The scheduled-publishing feature must not change any of this. These tests
// were written and passing before any scheduling code existed; if one ever
// fails, the feature has touched existing behaviour and must be fixed.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, makePackage, makeStaff, seedBasics, startDb, userOf } from "./helpers/db.js";
import { Package } from "../../src/models/Package.js";
import {
  approvePackageUpdates,
  createPackage,
  deletePackage,
  editPackage,
  getPackageBySlug,
  rejectPackageUpdates,
} from "../../src/controllers/package.controller.js";

let db;
let basics;
before(async () => {
  db = await startDb();
});
after(async () => db.stop());
beforeEach(async () => {
  await clearDb();
  basics = await seedBasics();
});

describe("createPackage (existing behaviour)", () => {
  test("admin create keeps the chosen status and has no pending edit", async () => {
    const admin = await makeStaff({ role: "admin" });
    const res = fakeRes();
    await createPackage(
      {
        user: userOf(admin),
        body: { title: "Admin pkg", slug: "admin-pkg", destination: basics.destination._id, duration: { days: 2, nights: 1 }, batch: [basics.batchId], status: "published" },
      },
      res,
    );
    assert.equal(res.statusCode, 201);
    const saved = await Package.findById(res.body.data._id).lean();
    assert.equal(saved.status, "published");
    assert.equal(saved.pendingUpdates, null);
  });

  test("staff create is forced to draft and stored as a pending edit", async () => {
    const staff = await makeStaff();
    const res = fakeRes();
    await createPackage(
      {
        user: userOf(staff),
        body: { title: "Staff pkg", slug: "staff-pkg", destination: basics.destination._id, duration: { days: 2, nights: 1 }, batch: [basics.batchId], status: "published" },
      },
      res,
    );
    assert.equal(res.statusCode, 201);
    const saved = await Package.findById(res.body.data._id).lean();
    assert.equal(saved.status, "draft");
    assert.ok(saved.pendingUpdates);
    assert.equal(saved.pendingUpdates.updatedBy, staff.name);
    assert.ok(saved.pendingUpdates.updatedAt instanceof Date);
  });
});

describe("editPackage (existing behaviour)", () => {
  test("staff edit is held as a pending edit; live fields unchanged", async () => {
    const staff = await makeStaff();
    const pkg = await makePackage(basics, { status: "published", description: "live" });
    const res = fakeRes();
    await editPackage({ user: userOf(staff), params: { id: String(pkg._id) }, body: { description: "staff change", batch: [] } }, res);
    const saved = await Package.findById(pkg._id).lean();
    assert.equal(saved.description, "live");
    assert.equal(saved.status, "published");
    assert.equal(saved.pendingUpdates.data.description, "staff change");
    assert.equal(saved.pendingUpdates.data.batch, undefined, "batch is stripped from pending edits");
  });

  test("admin edit writes live, clears any pending edit and never touches batch", async () => {
    const admin = await makeStaff({ role: "admin" });
    const pkg = await makePackage(basics, { pendingUpdates: { data: { description: "old staff" }, updatedBy: "x", updatedAt: new Date() } });
    const res = fakeRes();
    await editPackage({ user: userOf(admin), params: { id: String(pkg._id) }, body: { description: "admin change", batch: [] } }, res);
    const saved = await Package.findById(pkg._id).lean();
    assert.equal(saved.description, "admin change");
    assert.equal(saved.pendingUpdates, null);
    assert.deepEqual(saved.batch.map(String), [String(basics.batchId)]);
  });
});

describe("approvePackageUpdates (existing behaviour)", () => {
  test("Approve & Publish applies the pending edit, publishes, keeps batch, fills default author", async () => {
    const pkg = await makePackage(basics, {
      status: "draft",
      description: "live",
      pendingUpdates: { data: { description: "approved text", batch: [], author: "" }, updatedBy: "Staff", updatedAt: new Date() },
    });
    const res = fakeRes();
    await approvePackageUpdates({ params: { id: String(pkg._id) }, body: { publish: true } }, res);
    assert.equal(res.body.success, true);
    const saved = await Package.findById(pkg._id).lean();
    assert.equal(saved.status, "published");
    assert.equal(saved.description, "approved text");
    assert.equal(saved.pendingUpdates, null);
    assert.deepEqual(saved.batch.map(String), [String(basics.batchId)]);
    assert.equal(String(saved.author), String(basics.author._id));
  });

  test("Approve (without publish) keeps the current status", async () => {
    const pkg = await makePackage(basics, {
      status: "draft",
      pendingUpdates: { data: { description: "approved text", status: "published" }, updatedBy: "Staff", updatedAt: new Date() },
    });
    const res = fakeRes();
    await approvePackageUpdates({ params: { id: String(pkg._id) }, body: {} }, res);
    const saved = await Package.findById(pkg._id).lean();
    assert.equal(saved.status, "draft");
    assert.equal(saved.description, "approved text");
    assert.equal(saved.pendingUpdates, null);
  });

  test("Approve & Publish with no pending edit just publishes", async () => {
    const pkg = await makePackage(basics, { status: "draft", description: "live" });
    const res = fakeRes();
    await approvePackageUpdates({ params: { id: String(pkg._id) }, body: { publish: true } }, res);
    const saved = await Package.findById(pkg._id).lean();
    assert.equal(saved.status, "published");
    assert.equal(saved.description, "live");
  });
});

describe("rejectPackageUpdates, delete and public read (existing behaviour)", () => {
  test("reject drops the pending edit and leaves live fields alone", async () => {
    const pkg = await makePackage(basics, {
      status: "published",
      description: "live",
      pendingUpdates: { data: { description: "nope" }, updatedBy: "Staff", updatedAt: new Date() },
    });
    await rejectPackageUpdates({ params: { id: String(pkg._id) } }, fakeRes());
    const saved = await Package.findById(pkg._id).lean();
    assert.equal(saved.pendingUpdates, null);
    assert.equal(saved.description, "live");
    assert.equal(saved.status, "published");
  });

  test("delete removes the package", async () => {
    const pkg = await makePackage(basics);
    const res = fakeRes();
    await deletePackage({ params: { id: String(pkg._id) } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(await Package.findById(pkg._id), null);
  });

  test("the public slug lookup only returns published packages", async () => {
    await makePackage(basics, { slug: "hidden-one", status: "draft" });
    await makePackage(basics, { slug: "shown-one", status: "published" });
    const hidden = fakeRes();
    await getPackageBySlug({ params: { slug: "hidden-one" } }, hidden);
    assert.equal(hidden.statusCode, 404);
    const shown = fakeRes();
    await getPackageBySlug({ params: { slug: "shown-one" } }, shown);
    assert.equal(shown.statusCode, 200);
  });
});
