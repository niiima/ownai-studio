import mongoose from "mongoose";

import { changeUser, publicUser } from "../../../lib/auth/accounts.js";
import { withUser } from "../../../lib/auth/withUser.js";
import { sendError } from "../../../lib/db/sendError.js";

// PATCH { action }: approve, decline, block, unblock, makeAdmin or makeUser
async function handler(req, res) {
  const { userId } = req.query;

  if (req.method !== "PATCH") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed",
    });
  }

  if (!mongoose.isObjectIdOrHexString(userId)) {
    return res.status(400).json({ success: false, message: "Invalid user ID" });
  }

  try {
    const { user, status, problem } = await changeUser(
      req.user._id,
      userId,
      req.body?.action
    );

    if (problem) {
      return res.status(status).json({ success: false, message: problem });
    }

    return res.status(200).json({ success: true, user: publicUser(user) });
  } catch (error) {
    return sendError(res, "/api/users/[userId]", error, "The user was not changed");
  }
}

export default withUser(handler, { adminOnly: true });
