import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { dbConnect } from "../../config/db.js";

import {
  createBackup,
  restoreBackup,
} from "../../lib/backup/backupDatabase.js";
import { backupFileName, linesOf } from "../../lib/backup/backupFile.js";
import { sendError } from "../../lib/db/sendError.js";
import { withUser } from "../../lib/auth/withUser.js";

// All of it is in memory while it is restored.
const MAX_SIZE = 2 * 1024 ** 3;

export const config = {
  api: {
    bodyParser: false,
    responseLimit: false,
  },
};

async function handler(req, res) {
  try {
    await dbConnect();

    // Everything of this user in one file.
    if (req.method === "GET") {
      const { chats, lines } = await createBackup(req.user);

      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${backupFileName()}"`
      );

      res.setHeader("X-Chats", chats);

      return await pipeline(Readable.from(lines), res);
    }

    // Adds what is missing from such a file.
    if (req.method === "POST") {
      // Other websites cannot send this type without permission.
      if (!req.headers["content-type"]?.startsWith("application/json")) {
        return res.status(415).json({
          success: false,
          message: "A backup must be sent as JSON",
        });
      }

      const { problem, ...result } = await restoreBackup(
        linesOf(req, MAX_SIZE),
        req.user
      );

      if (problem) {
        return res.status(400).json({
          success: false,
          message: problem,
        });
      }

      return res.status(200).json({ success: true, ...result });
    }

    return res.status(405).json({
      success: false,
      message: "Method not allowed",
    });
  } catch (error) {
    // Half a file: the browser notices that it ends too early.
    if (res.headersSent) {
      console.error("/api/backup:", error);
      return res.destroy();
    }

    if (error.status === 413) {
      return res.status(413).json({ success: false, message: error.message });
    }

    return sendError(
      res,
      "/api/backup",
      error,
      req.method === "POST"
        ? "The backup was not fully restored. You can safely try again."
        : "The backup could not be made"
    );
  }
}

export default withUser(handler);
