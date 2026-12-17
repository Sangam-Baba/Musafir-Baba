// The job's publish step is a copy of "Approve & Publish". This proves the two
// produce the same package. If approvePackageUpdates changes, this fails until
// schedules/adapters/package.adapter.js is updated to match.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, makePackage, seedBasics, startDb } from "./helpers/db.js";
import { Package } from "../../src/models/Package.js";
import { approvePackageUpdates } from "../../src/controllers/package.controller.js";
import { packageAdapter } from "../../src/schedules/adapters/package.adapter.js";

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

// Fields that legitimately differ between two separate packages.
const comparable = (doc) => {
  const { _id, slug, canonicalUrl, createdAt, updatedAt, __v, ...rest } = doc;
  return JSON.parse(JSON.stringify(rest));
};

const cases = [
  {
    name: "draft with a waiting edit (author left empty)",
    fields: { status: "draft", description: "live", pendingUpdates: { data: { description: "new text", highlights: ["a", "b"], batch: [], author: "", title: "Same title" }, updatedBy: "Staff", updatedAt: new Date("2026-12-01T10:00:00Z") } },
  },
  {
    name: "published with a waiting edit",
    fields: { status: "published", description: "live", pendingUpdates: { data: { description: "new text", isFeatured: true, title: "Same title" }, updatedBy: "Staff", updatedAt: new Date("2026-12-01T10:00:00Z") } },
  },
  { name: "draft with no waiting edit", fields: { status: "draft", description: "live", title: "Same title" } },
];

for (const c of cases) {
  test(`same result as Approve & Publish: ${c.name}`, async () => {
    const a = await makePackage(basics, { title: "Same title", ...c.fields });
    const b = await makePackage(basics, { title: "Same title", ...c.fields });

    await approvePackageUpdates({ params: { id: String(a._id) }, body: { publish: true } }, fakeRes());
    const result = await packageAdapter.publish({
      targetId: b._id,
      expected: { status: c.fields.status, pendingAt: c.fields.pendingUpdates?.updatedAt || null },
    });
    assert.ok(result, "adapter publish should succeed");

    const viaApprove = await Package.findById(a._id).lean();
    const viaSchedule = await Package.findById(b._id).lean();
    assert.deepEqual(comparable(viaSchedule), comparable(viaApprove));
  });
}
