import User from "../../../models/User.js";

import { countAttempt, forgetAttempts } from "../../../lib/auth/attempts.js";
import { LOCK_AFTER, isPinFormat, readPin } from "../../../lib/auth/lock.js";
import { hashPassword, isPassword } from "../../../lib/auth/passwords.js";
import { MAX_PASSWORD_LENGTH } from "../../../lib/auth/rules.js";
import { lockSession } from "../../../lib/auth/sessions.js";
import { withUser } from "../../../lib/auth/withUser.js";
import { sendError } from "../../../lib/db/sendError.js";

/*
 * POST locks this browser now.
 * PUT { password, pin, lockAfter } sets the PIN. Without a PIN it only
 * changes the minutes, and needs no password.
 * DELETE { password } takes the PIN away.
 *
 * The password is asked for so that someone who finds the app open cannot
 * lock its owner out, or take the lock away.
 */
async function handler(req, res) {
  const fail = (status, message) =>
    res.status(status).json({ success: false, message });

  if (!["POST", "PUT", "DELETE"].includes(req.method)) {
    return fail(405, "Method not allowed");
  }

  const { user } = req;
  const { password, pin: typed, lockAfter } = req.body || {};
  const isRemoving = req.method === "DELETE";
  const pin = readPin(typed);

  try {
    if (req.method === "POST") {
      if (!user.lockAfter) return fail(409, "Set a PIN first.");

      await lockSession(req);

      return res.status(200).json({ success: true });
    }

    if (!isRemoving && !LOCK_AFTER.includes(lockAfter)) {
      return fail(400, "Choose after how many minutes the screen locks.");
    }

    if (!isRemoving && typed === undefined) {
      if (!user.lockAfter) return fail(409, "Set a PIN first.");

      await User.updateOne(
        { _id: user._id, pin: { $exists: true } },
        { $set: { lockAfter } }
      );

      return res.status(200).json({ success: true });
    }

    if (!isRemoving && !isPinFormat(pin)) {
      return fail(400, "The PIN needs 4 to 12 digits.");
    }

    const key = `password ${user._id}`;

    if (!countAttempt(key, 8)) {
      return fail(429, "Too many attempts. Wait ten minutes, then try again.");
    }

    const { password: hash } = await User.findById(user._id).lean();

    if (
      typeof password !== "string" ||
      password.length > MAX_PASSWORD_LENGTH ||
      !(await isPassword(password, hash))
    ) {
      return fail(400, "Your account password is wrong.");
    }

    forgetAttempts(key);

    await User.updateOne(
      { _id: user._id },
      isRemoving
        ? { $unset: { pin: 1, lockAfter: 1 } }
        : { $set: { pin: await hashPassword(pin), lockAfter } }
    );

    return res.status(200).json({ success: true });
  } catch (error) {
    return sendError(res, "/api/auth/lock", error, "The screen lock was not changed");
  }
}

export default withUser(handler);
