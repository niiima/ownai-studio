import { dbConnect } from "../../config/db.js";
import AppSettings from "../../models/AppSettings.js";
import { sendError } from "../../lib/db/sendError.js";
import { isInDocker } from "../../lib/docker.js";
import {
  isModelName,
  MODEL_NAME_PROBLEM,
  serverUrl,
} from "../../lib/llama/server.js";
import { withUser } from "../../lib/auth/withUser.js";

/*
 * { llamaUrl: as saved, envUrl: what is used while that is empty,
 *   networkAccess: whether other computers may use the app,
 *   inDocker: whether it is started with Docker }
 * PUT changes the fields that are sent.
 */
async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "PUT") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed",
    });
  }

  try {
    await dbConnect();

    let settings;

    if (req.method === "PUT") {
      const fields = {};

      if (req.body?.llamaUrl !== undefined) {
        const address = String(req.body.llamaUrl ?? "").trim();

        fields.llamaUrl = address ? serverUrl(address) : "";

        if (fields.llamaUrl === null) {
          return res.status(400).json({
            success: false,
            message: isModelName(address)
              ? MODEL_NAME_PROBLEM
              : "This is not a server address.",
          });
        }
      }

      if (typeof req.body?.networkAccess === "boolean") {
        fields.networkAccess = req.body.networkAccess;
      }

      settings = await AppSettings.findByIdAndUpdate(
        "app",
        { $set: fields },
        { upsert: true, returnDocument: "after" }
      ).lean();
    } else {
      settings = await AppSettings.findById("app").lean();
    }

    return res.status(200).json({
      success: true,
      llamaUrl: settings?.llamaUrl || "",
      envUrl: process.env.LLAMA_CPP_URL || "",
      networkAccess: Boolean(settings?.networkAccess),
      inDocker: isInDocker(),
    });
  } catch (error) {
    return sendError(res, "/api/settings", error, "The setting was not saved");
  }
}

export default withUser(handler, { adminOnly: true });
