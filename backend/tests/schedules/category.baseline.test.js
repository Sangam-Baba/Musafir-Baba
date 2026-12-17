// Stage 4 safety net: how the EXISTING category actions behave today.
// Scheduled activate/deactivate must not change any of this.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, startDb } from "./helpers/db.js";
import { Category } from "../../src/models/Category.js";
import { createCategory, getCategory, getCategoryBySlug, updateCategory } from "../../src/controllers/category.controller.js";

let db;
before(async () => {
  db = await startDb();
  await Category.init();
});
after(async () => db.stop());
beforeEach(async () => clearDb());

const res = () => {
  const r = fakeRes();
  r.set = () => r;
  return r;
};

describe("categories (existing behaviour)", () => {
  test("create defaults to active", async () => {
    const r = res();
    await createCategory({ body: { name: "Trekking", slug: "trekking" } }, r);
    assert.equal(r.statusCode, 201);
    assert.equal(r.body.data.isActive, true);
  });

  test("update by slug writes isActive as sent", async () => {
    await Category.create({ name: "Beach", slug: "beach" });
    const r = res();
    await updateCategory({ params: { slug: "beach" }, body: { isActive: false } }, r);
    assert.equal(r.statusCode, 200);
    assert.equal((await Category.findOne({ slug: "beach" }).lean()).isActive, false);
  });

  test("the website shows only active categories; ?all=true shows all", async () => {
    await Category.create({ name: "On", slug: "on" });
    await Category.create({ name: "Off", slug: "off", isActive: false });

    let r = res();
    await getCategory({ query: {} }, r);
    assert.deepEqual(r.body.data.map((c) => c.slug), ["on"]);

    r = res();
    await getCategory({ query: { all: "true" } }, r);
    assert.equal(r.body.data.length, 2);

    r = res();
    await getCategoryBySlug({ params: { slug: "off" } }, r);
    assert.equal(r.statusCode, 404);
  });
});
