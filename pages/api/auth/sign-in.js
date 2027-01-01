import User from "../../../models/User.js";

import { publicUser } from "../../../lib/auth/accounts.js";
import { countAttempt, forgetAttempts } from "../../../lib/auth/attempts.js";
import { isPassword } from "../../../lib/auth/passwords.js";
import { MAX_PASSWORD_LENGTH, nameKey } from "../../../lib/auth/rules.js";
import { startSession } from "../../../lib/auth/sessions.js";
import { withAccess } from "../../../lib/auth/withUser.js";
import { sendError } from "../../../lib/db/sendError.js";

// { name, password }
async function handler(req, res) {
  const fail = (status, message) =>
    res.status(status).json({ success: false, message });

  if (req.method !== "POST") return fail(405, "Method not allowed");

  const { name, password } = req.body || {};

  if (
    typeof name !== "string" ||
    typeof password !== "string" ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    return fail(400, "Enter your name and password.");
  }

  const key = nameKey(name);
  const address = req.socket.remoteAddress;
  const ofName = `sign-in ${address} ${key.slice(0, 100)}`;

  // By address too, for someone who tries many names.
  if (!countAttempt(`sign-in ${address}`, 50) || !countAttempt(ofName, 8)) {
    return fail(429, "Too many attempts. Wait ten minutes, then try again.");
  }

  try {
    const user = await User.findOne({ nameKey: key }).lean();

    if (!(await isPassword(password, user?.password))) {
      return fail(401, "The name or the password is wrong.");
    }

    forgetAttempts(ofName);

    if (user.status === "blocked") {
      return fail(403, "An admin has blocked this account.");
    }

    await startSession(req, res, user._id);

    return res.status(200).json({ success: true, user: publicUser(user) });
  } catch (error) {
    return sendError(res, "/api/auth/sign-in", error, "Signing in failed");
  }
}

export default withAccess(handler);
