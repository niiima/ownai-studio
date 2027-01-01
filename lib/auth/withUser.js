import { dbConnect } from "../../config/db.js";
import AppSettings from "../../models/AppSettings.js";

import { sendError } from "../db/sendError.js";
import { isFromThisApp, isFromThisComputer } from "./request.js";
import { findSignedIn, keepActive } from "./sessions.js";

// "error" is what the chat itself reads.
const refuse = (res, status, code, message) =>
  res.status(status).json({ success: false, code, message, error: message });

/*
 * For the few routes that work without an account. Every other route
 * uses withUser. Opens the database, and refuses other computers until
 * an admin has allowed them.
 */
export const withAccess = (handler) => async (req, res) => {
  try {
    if (!isFromThisApp(req)) {
      return refuse(res, 403, "other_site", "This request came from another site.");
    }

    await dbConnect();

    if (!isFromThisComputer(req)) {
      const settings = await AppSettings.findById("app").lean();

      if (!settings?.networkAccess) {
        return refuse(
          res,
          403,
          "local_only",
          "This app can only be used on the computer it runs on."
        );
      }
    }
  } catch (error) {
    return sendError(res, req.url.split("?")[0], error, "The request failed");
  }

  return handler(req, res);
};

/*
 * For every route with something private. Refuses it while the screen is
 * locked, so that the lock is more than a cover over the page.
 *
 * handler gets req.user, and has to look only for what belongs to it:
 * owner: req.user._id.
 *
 * adminOnly: true, or the methods that only an admin may use.
 */
export const withUser = (handler, { adminOnly = [] } = {}) =>
  withAccess(async (req, res) => {
    let user;
    let isLocked;

    try {
      ({ user, isLocked } = await findSignedIn(req));

      // The page reads by itself, but changes come from the person.
      // Without a lock too, so that setting one does not lock at once.
      if (user && !isLocked && !["GET", "HEAD"].includes(req.method)) {
        await keepActive(req);
      }
    } catch (error) {
      return sendError(res, req.url.split("?")[0], error, "The request failed");
    }

    if (!user) return refuse(res, 401, "signed_out", "Sign in first.");

    if (user.status !== "active") {
      return refuse(res, 403, "pending", "An admin has to approve your account first.");
    }

    if (isLocked) {
      return refuse(res, 423, "locked", "The screen is locked. Unlock it first.");
    }

    if (
      (adminOnly === true || adminOnly.includes(req.method)) &&
      user.role !== "admin"
    ) {
      return refuse(res, 403, "admin_only", "Only an admin can do this.");
    }

    req.user = user;

    return handler(req, res);
  });
