import AppSettings from "../../../models/AppSettings.js";
import User from "../../../models/User.js";

import {
  adoptOwnerless,
  needsSetup,
  publicUser,
} from "../../../lib/auth/accounts.js";
import { isFromThisComputer } from "../../../lib/auth/request.js";
import { findUser } from "../../../lib/auth/sessions.js";
import { withAccess } from "../../../lib/auth/withUser.js";
import { sendError } from "../../../lib/db/sendError.js";

/*
 * Who is signed in: { user, waiting, canRunCommands }, where waiting is
 * the number of people an admin has to approve. Or { user: null, needsSetup, isLocal }.
 */
async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed",
    });
  }

  try {
    const user = await findUser(req);

    res.setHeader("Cache-Control", "no-store");

    if (!user) {
      return res.status(200).json({
        success: true,
        user: null,
        needsSetup: await needsSetup(),
        isLocal: isFromThisComputer(req),
      });
    }

    if (user.founder && user.status === "active") {
      await adoptOwnerless(user._id);
    }

    const isAdmin = user.role === "admin" && user.status === "active";
    const settings = isAdmin ? await AppSettings.findById("app").lean() : null;

    return res.status(200).json({
      success: true,
      user: publicUser(user),
      canRunCommands: Boolean(settings?.commands?.enabled),
      waiting:
        user.role === "admin"
          ? await User.countDocuments({ status: "pending" })
          : 0,
    });
  } catch (error) {
    return sendError(res, "/api/auth/me", error, "Your account was not loaded");
  }
}

export default withAccess(handler);
