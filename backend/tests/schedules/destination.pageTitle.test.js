// The optional on-page heading (pageTitle) of destinations.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import { clearDb, fakeRes, startDb } from "./helpers/db.js";
import { Destination } from "../../src/models/Destination.js";
import { getDestinationBySlug, getSubDestinationBySlug, updateDestination } from "../../src/controllers/destination.controller.js";
import { destinationAdapter } from "../../src/schedules/adapters/destination.adapter.js";

let db;
before(async () => {
  db = await startDb();
  await Destination.init();
});
after(async () => db.stop());
beforeEach(async () => clearDb());

const patch = async (id, body) => {
  const res = fakeRes();
  await updateDestination({ params: { id: String(id) }, body }, res);
  assert.equal(res.statusCode, 200);
};

describe("destination page heading", () => {
  test("is saved, served on both public pages, and can be cleared", async () => {
    const parent = await Destination.create({ name: "Uttarakhand", country: "India", state: "Uttarakhand", status: "published" });
    const sub = await Destination.create({ name: "Char Dham Yatra Packages", country: "India", state: "Uttarakhand", parent: parent._id, status: "published" });

    await patch(parent._id, { pageTitle: "Uttarakhand Tours" });
    await patch(sub._id, { pageTitle: "  Char Dham Yatra 2027  " });

    let res = fakeRes();
    await getDestinationBySlug({ params: { slug: "uttarakhand" } }, res);
    assert.equal(res.body.data.pageTitle, "Uttarakhand Tours");

    res = fakeRes();
    await getSubDestinationBySlug({ params: { parentSlug: "uttarakhand", subSlug: "char-dham-yatra-packages" } }, res);
    assert.equal(res.body.data.pageTitle, "Char Dham Yatra 2027");
    assert.equal(res.body.data.name, "Char Dham Yatra Packages");

    await patch(sub._id, { pageTitle: "   " });
    const cleared = await Destination.findById(sub._id).lean();
    assert.equal(cleared.pageTitle, "");
    assert.equal(cleared.slug, "char-dham-yatra-packages");
  });

  test("scheduled changes: blank on an old destination is no change, a new heading is", async () => {
    const d = await Destination.create({ name: "Goa", country: "India", state: "Goa" });
    const live = await Destination.findById(d._id).lean();
    assert.deepEqual(destinationAdapter.diffContent(live, { pageTitle: "" }).fields, []);
    assert.deepEqual(destinationAdapter.diffContent(live, { pageTitle: "Goa Trips" }).fields, ["pageTitle"]);
  });
});
