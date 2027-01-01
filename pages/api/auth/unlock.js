import User from "../../../models/User.js";

import { countAttempt, forgetAttempts } from "../../../lib/auth/attempts.js";
import { MAX_PIN_TRIES, isPinFormat, readPin } from "../../../lib/auth/lock.js";
import { isPassword } from "../../../lib/auth/passwords.js";
import { MAX_PASSWORD_LENGTH } from "../../../lib/auth/rules.js";
import {
  countPinTry,
  findSignedIn,
  unlockSession,
} from "../../../lib/auth/sessions.js";
import { withAccess } from "../../../lib/auth/withUser.js";
import { sendError } from "../../../lib/db/sendError.js";

// { pin } or { password }: opens the locked screen of this browser.
async function handler(req, res) {
  const fail = (status, message, code) =>
    res.status(status).json({ success: false, message, code });

  if (req.method !== "POST") return fail(405, "Method not allowed");

  const { pin: typed, password } = req.body || {};

  try {
    const { user, isLocked } = await findSignedIn(req);

    if (!user) return fail(401, "Sign in first.", "signed_out");
    if (!isLocked) return res.status(200).json({ success: true });

    const secrets = await User.findById(user._id).select("pin password").lean();

    if (typeof password === "string") {
      const key = `password ${user._id}`;

      if (!countAttempt(key, 8)) {
        return fail(429, "Too many attempts. Wait ten minutes, then try again.");
      }

      if (
        password.length > MAX_PASSWORD_LENGTH ||
        !(await isPassword(password, secrets?.password))
      ) {
        return fail(400, "The password is wrong.");
      }

      forgetAttempts(key);
    } else {
      const pin = readPin(typed);

      // Cannot be right, so it does not use up a try.
      if (!isPinFormat(pin)) return fail(400, "The PIN has 4 to 12 digits.");

      // Counted before the check, so that many at once do not get through.
      const tries = await countPinTry(req);

      if (!tries || !(await isPassword(pin, secrets?.pin))) {
        const left = tries ? MAX_PIN_TRIES - tries : 0;

        return left > 0
          ? fail(400, `Wrong PIN. ${left} ${left === 1 ? "try" : "tries"} left.`)
          : fail(
              403,
              "Too many wrong PINs. Use your account password.",
              "pin_blocked"
            );
      }
    }

    await unlockSession(req);

    return res.status(200).json({ success: true });
  } catch (error) {
    return sendError(res, "/api/auth/unlock", error, "The screen was not unlocked");
  }
}

export default withAccess(handler);
