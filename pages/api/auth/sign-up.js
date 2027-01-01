import {
  adoptOwnerless,
  createAccount,
  publicUser,
} from "../../../lib/auth/accounts.js";
import { countAttempt } from "../../../lib/auth/attempts.js";
import { isFromThisComputer } from "../../../lib/auth/request.js";
import { readAccount } from "../../../lib/auth/rules.js";
import { startSession } from "../../../lib/auth/sessions.js";
import { withAccess } from "../../../lib/auth/withUser.js";
import { sendError } from "../../../lib/db/sendError.js";

// { name, password }: the first account is the admin, later ones wait.
async function handler(req, res) {
  const fail = (status, message) =>
    res.status(status).json({ success: false, message });

  if (req.method !== "POST") return fail(405, "Method not allowed");

  const { problem, ...account } = readAccount(req.body);

  if (problem) return fail(400, problem);

  if (!countAttempt(`sign-up ${req.socket.remoteAddress}`, 10)) {
    return fail(429, "Too many new accounts. Wait ten minutes, then try again.");
  }

  try {
    const made = await createAccount(account, isFromThisComputer(req));

    if (made.problem) return fail(made.status, made.problem);

    if (made.user.founder) await adoptOwnerless(made.user._id);

    await startSession(req, res, made.user._id);

    return res.status(201).json({ success: true, user: publicUser(made.user) });
  } catch (error) {
    return sendError(res, "/api/auth/sign-up", error, "The account was not made");
  }
}

export default withAccess(handler);
