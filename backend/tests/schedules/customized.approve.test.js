// Stage 6: who may Approve / Reject waiting changes on Customized Packages.
// Real HTTP requests through the routers, mounted in the same order as
// routes/index.js: the switch router first, then the existing routes.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import crypto from "crypto";

import { clearDb, makeStaff, seedBasics, startDb } from "./helpers/db.js";
import { CustomizedTourPackage } from "../../src/models/CustomizedTourPackage.js";
import { Session } from "../../src/models/AuthSession.js";
import { signAccessToken } from "../../src/utils/tokens.js";
import customizedApproveRoutes from "../../src/schedules/customizedApprove.routes.js";
import customizedTourPackageRoute from "../../src/routes/customizedTourPackage.route.js";

process.env.JWT_ACCESS_SECRET ||= "test-access-secret";

let db;
let server;
let base;
let basics;
let admin;
let custOnly; // Customized Packages access only (can approve today)
let approver; // "Approve package changes" only
let both;

before(async () => {
  db = await startDb();
  const app = express();
  app.use(express.json());
  const api = express.Router();
  api.use("/customizedtourpackage", customizedApproveRoutes);
  api.use("/customizedtourpackage", customizedTourPackageRoute);
  app.use("/api", api);
  await new Promise((r) => {
    server = app.listen(0, r);
  });
  base = `http://127.0.0.1:${server.address().port}/api/customizedtourpackage`;
});
after(async () => {
  server.close();
  await db.stop();
  delete process.env.CUSTOMIZED_APPROVE_USES_PACKAGE_PERMISSION;
});
beforeEach(async () => {
  await clearDb();
  basics = await seedBasics();
  admin = await makeStaff({ role: "admin" });
  custOnly = await makeStaff({ permissions: ["customized-tour-package"] });
  approver = await makeStaff({ permissions: ["holidays-approve"] });
  both = await makeStaff({ permissions: ["customized-tour-package", "holidays-approve"] });
});

async function tokenFor(staff) {
  const sessionId = crypto.randomUUID();
  await Session.create({ userId: staff._id, sessionId });
  return signAccessToken({ sub: String(staff._id), role: staff.role, name: staff.name, sessionId });
}

const withPending = () =>
  CustomizedTourPackage.create({
    title: `C ${crypto.randomUUID()}`,
    slug: `c-${crypto.randomUUID()}`,
    destination: basics.destination._id,
    plans: [{ title: "Std", include: "x", price: 100 }],
    status: "draft",
    pendingUpdates: { data: { description: "approved text" }, updatedBy: "Staff", updatedAt: new Date() },
  });

async function call(staff, id, action) {
  const res = await fetch(`${base}/${id}/${action}`, { method: "PATCH", headers: { Authorization: `Bearer ${await tokenFor(staff)}` } });
  return res.status;
}

const cases = [
  ["admin", () => admin],
  ["Customized Packages access only", () => custOnly],
  ["Approve package changes only", () => approver],
  ["both permissions", () => both],
];

describe("switch OFF: exactly today's behaviour", () => {
  before(() => delete process.env.CUSTOMIZED_APPROVE_USES_PACKAGE_PERMISSION);
  const expected = { admin: 200, "Customized Packages access only": 200, "Approve package changes only": 403, "both permissions": 200 };
  for (const [name, who] of cases) {
    test(`approve as ${name} → ${expected[name]}`, async () => {
      const p = await withPending();
      assert.equal(await call(who(), p._id, "approve"), expected[name]);
      assert.equal((await CustomizedTourPackage.findById(p._id).lean()).status, expected[name] === 200 ? "published" : "draft");
    });
    test(`reject as ${name} → ${expected[name]}`, async () => {
      const p = await withPending();
      assert.equal(await call(who(), p._id, "reject"), expected[name]);
    });
  }
});

describe("switch ON: the packages rule (Approve package changes)", () => {
  before(() => {
    process.env.CUSTOMIZED_APPROVE_USES_PACKAGE_PERMISSION = "true";
  });
  after(() => delete process.env.CUSTOMIZED_APPROVE_USES_PACKAGE_PERMISSION);
  const expected = { admin: 200, "Customized Packages access only": 403, "Approve package changes only": 200, "both permissions": 200 };
  for (const [name, who] of cases) {
    test(`approve as ${name} → ${expected[name]}`, async () => {
      const p = await withPending();
      assert.equal(await call(who(), p._id, "approve"), expected[name]);
      const live = await CustomizedTourPackage.findById(p._id).lean();
      assert.equal(live.status, expected[name] === 200 ? "published" : "draft");
      if (expected[name] === 200) assert.equal(live.description, "approved text", "same Approve as before");
    });
    test(`reject as ${name} → ${expected[name]}`, async () => {
      const p = await withPending();
      assert.equal(await call(who(), p._id, "reject"), expected[name]);
    });
  }

  test("other routes are untouched (a staff edit still goes through the existing route)", async () => {
    const p = await withPending();
    const res = await fetch(`${base}/${p._id}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${await tokenFor(custOnly)}`, "Content-Type": "application/json" },
      body: JSON.stringify({ description: "edited" }),
    });
    assert.equal(res.status, 200);
  });

  test("no token: 401 as before", async () => {
    const p = await withPending();
    const res = await fetch(`${base}/${p._id}/approve`, { method: "PATCH" });
    assert.equal(res.status, 401);
  });
});
