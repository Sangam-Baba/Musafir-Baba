// Stage 3 safety net: how the EXISTING destination actions behave today.
// Scheduled publishing must not change any of this. Written and passing before
// any destination scheduling code ran.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, startDb } from "./helpers/db.js";
import { Destination } from "../../src/models/Destination.js";
import {
  createDestination,
  deleteDestination,
  getDestinationBySlug,
  getSubDestinationBySlug,
  updateDestination,
} from "../../src/controllers/destination.controller.js";

let db;
before(async () => {
  db = await startDb();
  await Destination.init();
});
after(async () => db.stop());
beforeEach(async () => clearDb());

const make = (over = {}) => Destination.create({ name: `D ${Math.random()}`, country: "India", state: `S ${Math.random()}`, ...over });

describe("destinations (existing behaviour)", () => {
  test("create keeps the chosen status; default is draft", async () => {
    const res = fakeRes();
    await createDestination({ body: { name: "Goa", country: "India", state: "Goa" } }, res);
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.data.status, "draft");
    assert.equal(res.body.data.slug, "goa");

    const res2 = fakeRes();
    await createDestination({ body: { name: "Kerala", country: "India", state: "Kerala", status: "published" } }, res2);
    assert.equal(res2.body.data.status, "published");
  });

  test("update writes status as sent and keeps the slug", async () => {
    const d = await make({ name: "Ladakh", state: "Ladakh" });
    const res = fakeRes();
    await updateDestination({ params: { id: String(d._id) }, body: { status: "published" } }, res);
    assert.equal(res.statusCode, 200);
    const after = await Destination.findById(d._id).lean();
    assert.equal(after.status, "published");
    assert.equal(after.slug, "ladakh");
  });

  test("public pages show only published destinations; a sub page needs a published parent", async () => {
    const parent = await make({ name: "Himachal", state: "Himachal", status: "draft" });
    await make({ name: "Manali", state: "Himachal", parent: parent._id, status: "published" });

    let res = fakeRes();
    await getDestinationBySlug({ params: { slug: "himachal" } }, res);
    assert.equal(res.body.data, null);

    res = fakeRes();
    await getSubDestinationBySlug({ params: { parentSlug: "himachal", subSlug: "manali" } }, res);
    assert.equal(res.body.data, null, "hidden while the parent is a draft");

    await Destination.updateOne({ _id: parent._id }, { status: "published" });
    res = fakeRes();
    await getSubDestinationBySlug({ params: { parentSlug: "himachal", subSlug: "manali" } }, res);
    assert.equal(res.body.data.name, "Manali");
  });

  test("a destination with sub-destinations can't be deleted", async () => {
    const parent = await make();
    await make({ parent: parent._id });
    const res = fakeRes();
    await deleteDestination({ params: { id: String(parent._id) } }, res);
    assert.equal(res.statusCode, 400);
    assert.ok(await Destination.findById(parent._id));
  });
});
