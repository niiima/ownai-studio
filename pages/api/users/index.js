import User from "../../../models/User.js";

import { publicUser } from "../../../lib/auth/accounts.js";
import { withUser } from "../../../lib/auth/withUser.js";
import { sendError } from "../../../lib/db/sendError.js";

async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed",
    });
  }

  try {
    const users = await User.find({}).sort({ createdAt: 1 }).lean();

    return res.status(200).json({ success: true, users: users.map(publicUser) });
  } catch (error) {
    return sendError(res, "/api/users", error, "The users were not loaded");
  }
}

export default withUser(handler, { adminOnly: true });
