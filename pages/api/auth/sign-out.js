import { endSession } from "../../../lib/auth/sessions.js";
import { withAccess } from "../../../lib/auth/withUser.js";
import { sendError } from "../../../lib/db/sendError.js";

async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed",
    });
  }

  try {
    await endSession(req, res);

    return res.status(200).json({ success: true });
  } catch (error) {
    return sendError(res, "/api/auth/sign-out", error, "Signing out failed");
  }
}

export default withAccess(handler);
