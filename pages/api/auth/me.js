import User from "../../../models/User.js";

import {
  adoptOwnerless,
  needsSetup,
  publicUser,
} from "../../../lib/auth/accounts.js";
import { isFromThisComputer } from "../../../lib/auth/request.js";
import { findSignedIn } from "../../../lib/auth/sessions.js";
import { withAccess } from "../../../lib/auth/withUser.js";
import { sendError } from "../../../lib/db/sendError.js";

/*
 * Who is signed in: { user, waiting }, where waiting is the number of
 * people an admin has to approve. Or { user: null, needsSetup, isLocal }.
 *
 * With a screen lock also lock: { after, left }, in minutes and in
 * milliseconds. When it is locked: { user, lock: { left: 0, isPinBlocked } }.
 */
async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed",
    });
  }

  try {
    const { user, left, isLocked, isPinBlocked } = await findSignedIn(req);

    res.setHeader("Cache-Control", "no-store");

    if (!user) {
      return res.status(200).json({
        success: true,
        user: null,
        needsSetup: await needsSetup(),
        isLocal: isFromThisComputer(req),
      });
    }

    if (isLocked) {
      return res.status(200).json({
        success: true,
        user: publicUser(user),
        lock: { left, isPinBlocked },
      });
    }

    if (user.founder && user.status === "active") {
      await adoptOwnerless(user._id);
    }

    return res.status(200).json({
      success: true,
      user: publicUser(user),
      lock: user.lockAfter ? { after: user.lockAfter, left } : null,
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
