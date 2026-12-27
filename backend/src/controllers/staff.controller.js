import { Staff } from "../models/Staff.js";
import bcrypt from "bcrypt";
import { AuthLog } from "../models/AuthLog.js";
import { AuditLog } from "../models/AuditLog.js";
import { Session } from "../models/AuthSession.js";
import { v4 as uuid } from "uuid";
import {
  signAccessToken,
  signPreviewToken,
  signRefreshToken,
  verifyAccess,
  verifyRefresh,
} from "../utils/tokens.js";
import { parseUserAgent } from "./auth.controller.js";
import { OWNER_ROLES, PAYU_MONITOR_PERMISSION } from "../middleware/payuMonitorAccess.js";

// Only admin/superadmin may hand out admin roles or the PayU Monitor
// permission. A staff member with Role Management keeps doing everything
// else as before. Returns the requester's role from the database.
async function requesterRole(req) {
  const me = await Staff.findById(req.user?.sub).select("role").lean();
  return me?.role;
}

function issueTokens(userId, role, permissions, sessionId) {
  const accessToken = signAccessToken({
    sub: userId,
    role,
    permissions,
    sessionId,
  });
  const refreshToken = signRefreshToken({
    sub: userId,
    role,
    permissions,
    sessionId,
  });
  return { accessToken, refreshToken };
}

const getAllAdmin = async (req, res) => {
  try {
    const query = {};
    if (req.query.email) query.email = req.query.email;

    // Step 1: get users
    const users = await Staff.find(query)
      .select("-password -refresh_token -otp -otpExpire")
      .lean();

    if (!users.length) {
      return res
        .status(404)
        .json({ success: false, message: "No admin found" });
    }

    const userIds = users.map((u) => u._id);

    // Step 2: Lookup logs & sessions
    const [logs, sessions] = await Promise.all([
      AuthLog.find({ userId: { $in: userIds } })
        .sort({ timestamp: -1 })
        .lean(),
      Session.find({ userId: { $in: userIds } })
        .sort({ loginAt: -1 })
        .lean(),
    ]);
    // Step 3: Map each user with latest session + logs
    const result = users.map((user) => {
      const userLogs = logs.filter(
        (l) => String(l.userId) === String(user._id),
      );
      const userSessions = sessions.filter(
        (s) => String(s.userId) === String(user._id),
      );

      const lastLogin =
        userLogs.find(
          (log) =>
            log.eventType === "login" &&
            !log.userAgent.includes("PostmanRuntime"),
        ) || userLogs.find((log) => log.eventType === "login");
      const lastLogout = userLogs.find((log) => log.eventType === "logout");
      const activeSession = userSessions.find((s) => s.status === "active");
      // console.log("UA:", lastLogin);
      return {
        ...user,
        loginInfo: {
          lastLoginAt: lastLogin?.timestamp || null,
          lastLogoutAt: lastLogout?.timestamp || null,
          device: lastLogin ? parseUserAgent(lastLogin.userAgent) : "Unknown",
          ip: lastLogin?.ip || null,
          multipleDevices: userSessions.length > 1,
          currentStatus: activeSession ? "Online" : "Offline",
        },
      };
    });

    res.status(200).json({
      success: true,
      count: result.length,
      data: result,
    });
  } catch (error) {
    console.log("GetAllUsers error:", error);
    res
      .status(500)
      .json({ success: false, message: "Server error", error: error.message });
  }
};
const registerAdmin = async (req, res) => {
  try {
    const { name, email, password, phone, designation } = req.body;
    if (!name || !email || !password || !phone || !designation) {
      return res
        .status(400)
        .json({ success: false, message: "All fields are required" });
    }
    const exist = await Staff.findOne({ email });
    if (exist) {
      return res
        .status(409)
        .json({ success: false, message: "Staff Already exist" });
    }
    const hashedpassword = await bcrypt.hash(password, 10);
    const byOwner = OWNER_ROLES.has(await requesterRole(req));
    let role = req.body.role || "staff";
    let permissions = req.body?.permissions ?? [];
    if (!byOwner) {
      if (OWNER_ROLES.has(role)) role = "staff";
      if (Array.isArray(permissions)) permissions = permissions.filter((p) => p !== PAYU_MONITOR_PERMISSION);
    }
    const user = new Staff({
      name,
      email,
      password: hashedpassword,
      phone,
      role,
      permissions,
      designation,
    });
    await user.save();
    return res
      .status(201)
      .json({ success: true, message: "Staff Registerrd Successfully" });
  } catch (error) {
    console.log("Staff Registration failed", error.message);
    res
      .status(500)
      .json({ success: false, message: "Server error", error: error.message });
  }
};

const loginAdmin = async (req, res) => {
  const { email, password } = req.body;
  try {
    const user = await Staff.findOne({ email }).select("+password");
    if (!user) {
      return res
        .status(401)
        .json({ success: false, message: "Staff not register" });
    }

    if (user.isActive === false || user.dateOfLeaving) {
      return res
        .status(403)
        .json({ success: false, message: "Account has been deactivated. Please contact an administrator." });
    }

    const isPasswordCorrect = await bcrypt.compare(password, user.password);
    if (!isPasswordCorrect) {
      return res
        .status(401)
        .json({ success: false, message: "Staff Unauthorized" });
    }
    const ip =
      req.headers["x-forwarded-for"]?.split(",")[0] ||
      req.socket.remoteAddress ||
      req.ip;

    const sessionId = uuid();
    await AuthLog.create({
      userId: user._id,
      sessionId,
      success: true,
      eventType: "login",
      ip: ip,
      userAgent: req.headers["user-agent"],
    });
    // Create session record
    await Session.create({
      userId: user._id,
      sessionId,
      ip: ip,
      userAgent: req.headers["user-agent"],
      status: "active",
      loginAt: new Date(),
      lastSeen: new Date(),
    });

    const { accessToken, refreshToken } = issueTokens(
      user._id,
      user.role,
      user.permissions,
      sessionId,
    );

    const cookieOption = {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      domain: undefined,
      path: "/",
    };

    res.cookie("admin_refresh_token", refreshToken, cookieOption);

    return res.status(200).json({
      success: true,
      message: "Staff Login Successfully",
      accessToken,
      role: user.role,
      permissions: user.permissions,
    });
  } catch (error) {
    console.log("Login failed ", error.message);
    return res
      .status(500)
      .json({ success: false, message: "Server Error", error: error.message });
  }
};

const refresh = async (req, res) => {
  try {
    const token = req.cookies?.admin_refresh_token;
    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Missing refresh token or Unauthorized",
      });
    }

    const payload = verifyRefresh(token);

    const { accessToken, refreshToken } = issueTokens(
      payload.sub,
      payload.role,
      payload.permissions,
      payload.sessionId,
    );
    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      domain: undefined,
      path: "/",
    };

    res.cookie("admin_refresh_token", refreshToken, cookieOptions);

    return res.json({
      accessToken,
      role: payload.role,
      permissions: payload.permissions,
    });
  } catch (error) {
    console.log("Refresh token error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};
const logout = async (req, res) => {
  const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    domain: undefined,
    path: "/",
  };
  
  try {
    const { sessionId } = req.user || {};
    
    // Always clear the cookie first
    res.clearCookie("admin_refresh_token", cookieOptions);
    
    if (sessionId) {
      const ip = req.headers["x-forwarded-for"]?.split(",")[0] || req.ip;
      await AuthLog.create({
        userId: req?.user?.sub,
        eventType: "logout",
        sessionId,
        ip: ip,
        userAgent: req.headers["user-agent"],
      });

      await Session.updateOne(
        { sessionId },
        { status: "logout", logoutAt: new Date() },
      );
    }
    
    return res
      .status(200)
      .json({ success: true, message: "Logout successful" });
  } catch (error) {
    console.log("Logout error:", error.message);
    // Even if DB update fails, we already cleared cookie
    return res
      .status(200) // Still return 200 because cookie was cleared
      .json({ success: true, message: "Logged out with minor errors" });
  }
};

const me = async (req, res) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const token = authHeader.split(" ")[1];
    const verifiedToken = verifyAccess(token);

    if (!verifiedToken) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const user = await Staff.findById(verifiedToken.sub).select("-password");

    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    return res.status(200).json({
      success: true,
      data: user,
    });
  } catch (error) {
    console.error("Me error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

const updateAdmin = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ success: false, message: "Invalid Id" });
    }
    const admin = await Staff.findById(id);
    if (!admin) {
      return res
        .status(404)
        .json({ success: false, message: "Admin not found" });
    }
    // A staffer with a recorded Date of Leaving cannot be flipped back to
    // Active through the plain toggle (or any other call to this generic
    // endpoint) -- Date of Leaving must be cleared in Settings first, which
    // is a deliberate, auditable action rather than a one-click toggle.
    if (req.body?.isActive === true && admin.dateOfLeaving) {
      return res.status(400).json({
        success: false,
        message: "This staff member has a recorded Date of Leaving and cannot be reactivated here. Clear their Date of Leaving in Settings first.",
      });
    }
    // Shift assignment only goes through the admin-only /api/shifts/assign
    if (req.body && "shift" in req.body) delete req.body.shift;
    // Not admin/superadmin: can't edit an admin, make anyone an admin, or
    // grant/remove PayU Monitor access (the account's current value is kept).
    if (!OWNER_ROLES.has(await requesterRole(req))) {
      if (OWNER_ROLES.has(admin.role)) {
        return res.status(403).json({ success: false, message: "Only an admin can edit an admin account" });
      }
      if (req.body && OWNER_ROLES.has(req.body.role)) delete req.body.role;
      if (req.body && Array.isArray(req.body.permissions)) {
        const had = (admin.permissions || []).includes(PAYU_MONITOR_PERMISSION);
        req.body.permissions = req.body.permissions.filter((p) => p !== PAYU_MONITOR_PERMISSION);
        if (had) req.body.permissions.push(PAYU_MONITOR_PERMISSION);
      }
    }
    if (req.body?.password) {
      const hashedpassword = await bcrypt.hash(req.body.password, 10);
      req.body.password = hashedpassword;
    }
    const updatedAdmin = await Staff.findByIdAndUpdate(id, req.body, {
      new: true,
    }).select("name email phone permissions designation");
    res.status(200).json({
      success: true,
      message: "Admin updated successfully",
      data: updatedAdmin,
    });
  } catch (error) {
    console.log("update admin error:", error.message);
    res
      .status(500)
      .json({ success: false, message: "Server error", error: error.message });
  }
};

const getAdminById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ success: false, message: "Invalid Id" });
    }
    const admin = await Staff.findById(id).select(
      " name email phone permissions role designation",
    );
    if (!admin) {
      return res
        .status(404)
        .json({ success: false, message: "Admin not found" });
    }
    res.status(200).json({
      success: true,
      message: "Admin found successfully",
      data: admin,
    });
  } catch (error) {
    console.log("getting admin by id error:", error.message);
    res
      .status(500)
      .json({ success: false, message: "Server error", error: error.message });
  }
};

const deleteAdmin = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res
        .status(400)
        .json({ success: false, message: "admin id not found" });
    }
    const user = await Staff.findById(id);
    if (!user) {
      return res
        .status(400)
        .json({ success: false, message: "staff not found" });
    }
    const deleteUser = await Staff.findByIdAndDelete(id);
    return res
      .status(200)
      .json({ success: true, message: "staff deleted successfully" });
  } catch (error) {
    console.log("Delete user error:", error.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error", error: error.message });
  }
};

const previewToken = async (req, res) => {
  try {
    const { role } = req.user;
    if (!role)
      return res
        .status(400)
        .json({ success: false, message: "Missing required things" });
    const token = signPreviewToken({ role });
    res
      .status(200)
      .json({ success: true, message: "Token Get Successfully", data: token });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

const adminUpdatePassword = async (req, res) => {
  try {
    const userId = req.user.sub;
    const { oldPassword, newPassword } = req.body;
    if (!oldPassword || !newPassword) {
      return res
        .status(400)
        .json({ success: false, message: "Missing required fields" });
    }
    const staff = await Staff.findById(userId);
    if (!staff) {
      return res
        .status(404)
        .json({ success: false, message: "Admin not found" });
    }
    const isPasswordCorrect = await bcrypt.compare(
      oldPassword,
      staff.password,
    );
    if (!isPasswordCorrect) {
      return res
        .status(401)
        .json({ success: false, message: "Old password is incorrect" });
    }
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    staff.password = hashedPassword;
    await staff.save();
    res
      .status(200)
      .json({ success: true, message: "Password updated successfully" });
  } catch (error) {
    console.log("update password error:", error.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

const adjustLeaveBalance = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      totalLeaveBalance,
      availableLeaveBalance,
      totalShortLeaveBalance,
      availableShortLeaveBalance,
      attendanceEligible,
      joiningDate,
      dateOfLeaving,
    } = req.body;

    if (!id) {
      return res.status(400).json({ success: false, message: "Invalid Id" });
    }

    const staff = await Staff.findById(id);
    if (!staff) {
      return res.status(404).json({ success: false, message: "Staff not found" });
    }

    const oldValues = {
      totalLeaveBalance: staff.totalLeaveBalance,
      availableLeaveBalance: staff.availableLeaveBalance,
      totalShortLeaveBalance: staff.totalShortLeaveBalance,
      availableShortLeaveBalance: staff.availableShortLeaveBalance,
      attendanceEligible: staff.attendanceEligible,
      joiningDate: staff.joiningDate,
      dateOfLeaving: staff.dateOfLeaving,
      isActive: staff.isActive,
    };

    if (totalLeaveBalance !== undefined) staff.totalLeaveBalance = totalLeaveBalance;
    if (availableLeaveBalance !== undefined) staff.availableLeaveBalance = availableLeaveBalance;
    if (totalShortLeaveBalance !== undefined) staff.totalShortLeaveBalance = totalShortLeaveBalance;
    if (availableShortLeaveBalance !== undefined) staff.availableShortLeaveBalance = availableShortLeaveBalance;
    if (attendanceEligible !== undefined) staff.attendanceEligible = attendanceEligible;
    if (joiningDate !== undefined) staff.joiningDate = joiningDate ? new Date(joiningDate) : null;
    // Setting a leaving date immediately deactivates the account (no scheduler
    // involved) — clearing it back to empty does NOT re-activate automatically,
    // since that would silently undo what may have been a separate, deliberate
    // manual deactivation.
    if (dateOfLeaving !== undefined) {
      const newDateOfLeaving = dateOfLeaving ? new Date(dateOfLeaving) : null;
      staff.dateOfLeaving = newDateOfLeaving;
      if (newDateOfLeaving) staff.isActive = false;
    }

    await staff.save();

    await AuditLog.create({
      userId: req.user.sub,
      userName: req.user.name || "Admin", // Fallback, could also fetch current admin
      role: req.user.role || "admin",
      actionType: "UPDATE",
      moduleName: "Staff Configuration",
      entityId: staff._id,
      documentTitle: staff.name,
      description: `Updated leave balances or attendance eligibility for ${staff.name}`,
      changes: {
        oldValue: oldValues,
        newValue: {
          totalLeaveBalance: staff.totalLeaveBalance,
          availableLeaveBalance: staff.availableLeaveBalance,
          totalShortLeaveBalance: staff.totalShortLeaveBalance,
          availableShortLeaveBalance: staff.availableShortLeaveBalance,
          attendanceEligible: staff.attendanceEligible,
          joiningDate: staff.joiningDate,
          dateOfLeaving: staff.dateOfLeaving,
          isActive: staff.isActive,
        }
      },
      metadata: {
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"]
      }
    });

    return res.status(200).json({
      success: true,
      message: "Staff balances updated successfully",
      data: staff,
    });
  } catch (error) {
    console.error("Adjust Leave Balance Error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

const getStaffAuthLogs = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;
    const { eventType, search, sort } = req.query;

    // 1. Fetch all staff to get their IDs and map them for quick lookup
    const staffQuery = {};
    if (search) {
      staffQuery.$or = [
        { name: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
      ];
    }
    const staffMembers = await Staff.find(staffQuery).select("name email role designation").lean();
    const staffIds = staffMembers.map(s => s._id);
    const staffMap = staffMembers.reduce((acc, curr) => {
      acc[curr._id.toString()] = curr;
      return acc;
    }, {});

    // 2. Query AuthLog using staff IDs
    const logQuery = { userId: { $in: staffIds } };
    if (eventType && eventType !== "all") {
      logQuery.eventType = eventType;
    }

    let sortOption = { timestamp: -1 };
    if (sort === "asc") {
      sortOption = { timestamp: 1 };
    }

    const totalLogs = await AuthLog.countDocuments(logQuery);
    const logs = await AuthLog.find(logQuery)
      .sort(sortOption)
      .skip(skip)
      .limit(limit)
      .lean();

    // 3. Manually map staff details onto the logs (since AuthLog.userId refs "User")
    const enrichedLogs = logs.map(log => {
      const staffInfo = staffMap[log.userId.toString()] || { name: "Unknown", email: "Unknown", role: "Unknown" };
      return {
        ...log,
        user: {
          name: staffInfo.name,
          email: staffInfo.email,
          role: staffInfo.role,
          designation: staffInfo.designation,
        },
        device: parseUserAgent(log.userAgent),
      };
    });

    return res.status(200).json({
      success: true,
      count: enrichedLogs.length,
      total: totalLogs,
      page,
      totalPages: Math.ceil(totalLogs / limit),
      data: enrichedLogs,
    });
  } catch (error) {
    console.error("Get Staff Auth Logs Error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

export {
  registerAdmin,
  updateAdmin,
  getAdminById,
  loginAdmin,
  logout,
  getAllAdmin,
  deleteAdmin,
  refresh,
  me,
  previewToken,
  adminUpdatePassword,
  adjustLeaveBalance,
  getStaffAuthLogs,
};
