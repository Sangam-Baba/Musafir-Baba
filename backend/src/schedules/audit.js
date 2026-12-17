import auditEmitter from "../services/audit.service.js";

// The global audit plugin only records changes made during a signed-in
// request. The background job has no request, so without this nothing it does
// would reach the Audit Log. This sends its entries through the same existing
// logging service (unchanged), attributed to the person who scheduled it.
export function logSystemAction({ schedule, actionType, moduleName, entityId, documentTitle, description, oldValue, newValue }) {
  try {
    const by = schedule?.createdBy || {};
    if (!by.id) return; // the audit log requires a user id
    auditEmitter.emit("log", {
      userId: by.id,
      userName: `System (scheduled by ${by.name || "unknown"})`,
      role: "system",
      actionType,
      moduleName,
      entityId,
      documentTitle: documentTitle || "N/A",
      description,
      changes: oldValue || newValue ? { oldValue, newValue } : undefined,
      metadata: { requestId: schedule?._id ? `schedule:${schedule._id}` : undefined, userAgent: "scheduled-publishing-job", ipAddress: "system" },
    });
  } catch (error) {
    console.error("[schedules] could not write audit log:", error.message);
  }
}
