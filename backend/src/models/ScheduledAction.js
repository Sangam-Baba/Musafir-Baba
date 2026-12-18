import mongoose from "mongoose";

// One scheduled publish / unpublish of one item (a package today; blogs, news
// etc. later). This is the only place schedules live: no existing model was
// changed for this feature.
//
// State machine:
//   awaiting_approval -> made by staff who can't approve changes in that
//                section (e.g. packages); an admin or an approver must
//                approve it before it can run
//   pending   -> waiting for runAt
//   held      -> not safe to run as scheduled (e.g. the waiting edit changed
//                after it was scheduled); a person must reschedule or cancel
//   done      -> ran successfully                         (final)
//   cancelled -> by a person, or automatically (reason)   (final)
//   skipped   -> its time window passed before it could run (final)
//   failed    -> gave up after MAX_ATTEMPTS errors        (final)
export const SCHEDULE_STATES = ["awaiting_approval", "pending", "held", "done", "cancelled", "skipped", "failed"];
export const ACTIVE_STATES = ["awaiting_approval", "pending", "held"];
// publish/unpublish change the item's status (one active of each per item);
// update applies scheduled content changes (several per item, run in time order).
// create makes a new item at runAt (sections that support it, e.g. Destinations Meta).
export const SCHEDULE_ACTIONS = ["publish", "unpublish", "update", "create"];
export const EXCLUSIVE_ACTIONS = ["publish", "unpublish"];
export const SCHEDULE_MODULES = ["package", "destination", "category", "customized", "destination-seo", "blog", "news", "webpage", "visa", "vehicle", "rental-city-page", "rental-special-page", "rental-special-type", "rental-special-subcategory", "rental-city", "vehicle-type"];

const actorSchema = new mongoose.Schema(
  {
    id: { type: mongoose.Schema.Types.ObjectId, default: null },
    name: { type: String, default: "" },
    role: { type: String, default: "" },
  },
  { _id: false }
);

// Every change to a schedule is appended here and never removed, so the
// Schedules tab can show its full story (the audit log expires after 180 days;
// this history does not).
const historySchema = new mongoose.Schema(
  {
    at: { type: Date, required: true },
    event: { type: String, required: true },
    // null actor = the system (the background job)
    by: { type: actorSchema, default: null },
    fromState: { type: String, default: null },
    toState: { type: String, default: null },
    note: { type: String, default: "" },
  },
  { _id: false }
);

const scheduledActionSchema = new mongoose.Schema(
  {
    module: { type: String, enum: SCHEDULE_MODULES, required: true },
    targetId: { type: mongoose.Schema.Types.ObjectId, required: true },
    // Copied when scheduled so the list still reads well if the item is deleted.
    targetTitle: { type: String, default: "" },
    action: { type: String, enum: SCHEDULE_ACTIONS, required: true },
    runAt: { type: Date, required: true },
    state: { type: String, enum: SCHEDULE_STATES, default: "pending" },
    // true while awaiting_approval/pending/held.
    active: { type: Boolean, default: true },
    // true for publish/unpublish. A partial unique index on active+exclusive
    // allows at most one active publish and one active unpublish per item;
    // content updates are not limited.
    exclusive: { type: Boolean, default: true },

    // Content updates only: the fields that person changed (new values), the
    // live values of those fields when it was scheduled, and their names.
    changes: { type: mongoose.Schema.Types.Mixed, default: null },
    baseValues: { type: mongoose.Schema.Types.Mixed, default: null },
    changedFields: { type: [String], default: [] },

    // What the item looked like when this was scheduled (or last confirmed).
    // The job only acts if the item still looks like this, which is how manual
    // changes are detected without hooking into any existing code.
    expected: {
      status: { type: String, default: null },
      // updatedAt of the waiting (pending) edit this publish will apply, or
      // null when there was no waiting edit.
      pendingAt: { type: Date, default: null },
    },
    // A publish that carries a waiting edit live ("publish changes").
    withChanges: { type: Boolean, default: false },
    // An unpublish created for an item that is still draft depends on an
    // earlier scheduled publish; this points at it.
    linkedPublishId: { type: mongoose.Schema.Types.ObjectId, default: null },

    createdBy: { type: actorSchema, required: true },
    approvedBy: { type: actorSchema, default: null },
    approvedAt: { type: Date, default: null },
    cancelledBy: { type: actorSchema, default: null },
    reason: { type: String, default: "" },

    // Runner bookkeeping
    attempts: { type: Number, default: 0 },
    lastError: { type: String, default: "" },
    lockedBy: { type: String, default: null },
    lockedUntil: { type: Date, default: null },
    executedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },

    history: { type: [historySchema], default: [] },
  },
  { timestamps: true }
);

scheduledActionSchema.index({ state: 1, runAt: 1 });
scheduledActionSchema.index({ module: 1, targetId: 1, active: 1 });
scheduledActionSchema.index({ createdAt: -1 });
scheduledActionSchema.index(
  { module: 1, targetId: 1, action: 1 },
  { unique: true, partialFilterExpression: { active: true, exclusive: true }, name: "one_active_publish_unpublish" }
);
// Name of an earlier version of that index (it also blocked several content
// updates). Dropped at startup if a database still has it; see runner.js.
export const OLD_UNIQUE_INDEX = "one_active_per_action";

export const ScheduledAction = mongoose.model("ScheduledAction", scheduledActionSchema);
