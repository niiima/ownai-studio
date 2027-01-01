import User from "../../../models/User.js";

import { countAttempt, forgetAttempts } from "../../../lib/auth/attempts.js";
import { hashPassword, isPassword } from "../../../lib/auth/passwords.js";
import { MAX_PASSWORD_LENGTH, passwordProblem } from "../../../lib/auth/rules.js";
import { endOtherSessions } from "../../../lib/auth/sessions.js";
import { withUser } from "../../../lib/auth/withUser.js";
import { sendError } from "../../../lib/db/sendError.js";

// { current, password }: changes one's own, and signs out other browsers.
async function handler(req, res) {
  const fail = (status, message) =>
    res.status(status).json({ success: false, message });

  if (req.method !== "POST") return fail(405, "Method not allowed");

  const { current, password } = req.body || {};
  const problem = passwordProblem(password);

  if (problem) return fail(400, problem);

  const key = `password ${req.user._id}`;

  if (!countAttempt(key, 8)) {
    return fail(429, "Too many attempts. Wait ten minutes, then try again.");
  }

  try {
    const { password: hash } = await User.findById(req.user._id).lean();

    if (
      typeof current !== "string" ||
      current.length > MAX_PASSWORD_LENGTH ||
      !(await isPassword(current, hash))
    ) {
      return fail(400, "Your current password is wrong.");
    }

    await User.updateOne(
      { _id: req.user._id },
      { $set: { password: await hashPassword(password) } }
    );

    await endOtherSessions(req.user._id, req);
    forgetAttempts(key);

    return res.status(200).json({ success: true });
  } catch (error) {
    return sendError(res, "/api/auth/password", error, "The password was not changed");
  }
}

export default withUser(handler);
