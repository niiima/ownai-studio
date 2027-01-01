import { randomUUID } from "node:crypto";

import User from "../../models/User.js";

import { withUser } from "../../lib/auth/withUser.js";
import { sendError } from "../../lib/db/sendError.js";
import { isBuiltIn, MAX_ROLES, readRole } from "../../lib/roles/roles.js";

/*
 * The roles of the person who is signed in. /api/auth/me sends them.
 *
 * PUT { key, name, text }  changes a role. Without a key it adds one.
 *                          Returns { key }
 * DELETE ?key=             removes an added role, or gives a built-in one
 *                          its first text again
 */
async function handler(req, res) {
  const _id = req.user._id;

  const refuse = (status, message) =>
    res.status(status).json({ success: false, message });

  try {
    if (req.method === "DELETE") {
      await User.updateOne(
        { _id },
        { $pull: { roles: { key: String(req.query.key ?? "") } } },
      );

      return res.status(200).json({ success: true });
    }

    if (req.method !== "PUT") return refuse(405, "Method not allowed");

    const { role, problem } = readRole(req.body || {});

    if (problem) return refuse(400, problem);

    const isNew = req.body.key === undefined;
    const key = isNew ? randomUUID() : String(req.body.key);

    const { matchedCount } = await User.updateOne(
      { _id, "roles.key": key },
      { $set: { "roles.$": { ...role, key } } },
    );

    if (!matchedCount) {
      if (!isNew && !isBuiltIn(key)) {
        return refuse(404, "This role no longer exists.");
      }

      const { matchedCount: added } = await User.updateOne(
        {
          _id,
          "roles.key": { $ne: key },
          [`roles.${MAX_ROLES - 1}`]: { $exists: false },
        },
        { $push: { roles: { ...role, key } } },
      );

      if (!added) return refuse(400, `There can be ${MAX_ROLES} roles.`);
    }

    return res.status(200).json({ success: true, key });
  } catch (error) {
    return sendError(res, "/api/roles", error, "The role was not saved");
  }
}

export default withUser(handler);
