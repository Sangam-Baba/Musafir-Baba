// Test helpers for the scheduled-publishing tests.
// Run with: npm run test:schedules
//
// The global audit plugin is attached first, exactly as server.js does, so the
// models behave in tests the way they do in production.
import "../../../src/config/mongoosePluginInit.js";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import { Package } from "../../../src/models/Package.js";
import { Category } from "../../../src/models/Category.js";
import { Destination } from "../../../src/models/Destination.js";
import { Staff } from "../../../src/models/Staff.js";
import { Author } from "../../../src/models/Authors.js";

// Same major version as production; already cached by the B2B tests.
const MONGO_VERSION = "8.0.4";

export async function startDb() {
  const server = await MongoMemoryServer.create({ binary: { version: MONGO_VERSION } });
  await mongoose.connect(server.getUri("schedulestest"));
  await Promise.all([Package.init(), Staff.init()]);
  return {
    stop: async () => {
      await mongoose.disconnect();
      await server.stop();
    },
  };
}

export async function clearDb() {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
}

// A minimal stand-in for Express's res object.
export function fakeRes() {
  const res = { statusCode: 200, body: undefined };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body) => {
    res.body = body;
    return res;
  };
  return res;
}

let seq = 0;

// Everything a package needs to exist: a destination, a category and a batch id.
export async function seedBasics() {
  seq += 1;
  const destination = await Destination.create({ name: `Dest ${seq}`, country: "India", state: `State ${seq}` });
  const category = await Category.create({ name: `Cat ${seq}`, slug: `cat-${seq}` });
  const author = await Author.create({ name: "Abhishek Rai", email: `author${seq}@example.com`, slug: `abhishek-${seq}` });
  return { destination, category, author, batchId: new mongoose.Types.ObjectId() };
}

export async function makePackage(basics, overrides = {}) {
  seq += 1;
  return Package.create({
    title: `Package ${seq}`,
    slug: `package-${seq}`,
    destination: basics.destination._id,
    mainCategory: basics.category._id,
    duration: { days: 3, nights: 2 },
    batch: [basics.batchId],
    status: "draft",
    ...overrides,
  });
}

export async function makeStaff(overrides = {}) {
  seq += 1;
  return Staff.create({
    name: `Person ${seq}`,
    email: `person${seq}@example.com`,
    phone: `90000${String(seq).padStart(5, "0")}`,
    password: "not-used-in-tests",
    role: "staff",
    permissions: [],
    ...overrides,
  });
}

export function userOf(staff) {
  return { sub: String(staff._id), role: staff.role, name: staff.name };
}
