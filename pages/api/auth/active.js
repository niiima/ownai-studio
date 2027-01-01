import { withUser } from "../../../lib/auth/withUser.js";

/*
 * The person is using the app. withUser has already saved that, as for
 * every request that changes something, and refuses it once locked.
 */
function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed",
    });
  }

  return res.status(200).json({ success: true });
}

export default withUser(handler);
