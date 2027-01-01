import { dbConnect } from "../../config/db.js";
import AppSettings from "../../models/AppSettings.js";
import { sendError } from "../../lib/db/sendError.js";
import { isInDocker } from "../../lib/docker.js";
import {
  isModelName,
  MODEL_NAME_PROBLEM,
  serverUrl,
} from "../../lib/llama/server.js";
import { isFromThisComputer } from "../../lib/auth/request.js";
import { endEveryAlways } from "../../lib/commands/approvals.js";
import { DEFAULT_IMAGE } from "../../lib/commands/docker.js";
import { readFolder } from "../../lib/commands/folder.js";
import { stopPreview } from "../../lib/commands/preview.js";
import { IN_DOCKER_PROBLEM, isImageName } from "../../lib/commands/settings.js";
import { withUser } from "../../lib/auth/withUser.js";

/*
 * The fields for { enabled, folder, image }, or { problem }. What is not
 * used yet can be anything, so it is only checked when it is turned on.
 */
async function readCommands(sent) {
  const enabled = sent.enabled === true;
  const image = String(sent.image ?? "").trim();
  const typed = String(sent.folder ?? "").trim();

  if (image && !isImageName(image)) {
    return { problem: "This is not the name of a Docker image." };
  }

  if (!enabled) return { commands: { enabled, image, folder: typed } };

  if (isInDocker()) return { problem: IN_DOCKER_PROBLEM };

  const { folder, problem } = await readFolder(typed);

  return problem ? { problem } : { commands: { enabled, image, folder } };
}

/*
 * { llamaUrl: as saved, envUrl: what is used while that is empty,
 *   networkAccess: whether other computers may use the app,
 *   commands: { enabled, folder, image, defaultImage },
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

      if (req.body?.commands) {
        // It opens a folder of this computer.
        if (!isFromThisComputer(req)) {
          return res.status(403).json({
            success: false,
            message: "Change this on the computer that the app runs on.",
          });
        }

        const { commands, problem } = await readCommands(req.body.commands);

        if (problem) {
          return res.status(400).json({ success: false, message: problem });
        }

        fields.commands = commands;
      }

      settings = await AppSettings.findByIdAndUpdate(
        "app",
        { $set: fields },
        { upsert: true, returnDocument: "after" }
      ).lean();

      // Both were started for what was there before.
      if (fields.commands) {
        endEveryAlways();
        stopPreview();
      }
    } else {
      settings = await AppSettings.findById("app").lean();
    }

    return res.status(200).json({
      success: true,
      llamaUrl: settings?.llamaUrl || "",
      envUrl: process.env.LLAMA_CPP_URL || "",
      networkAccess: Boolean(settings?.networkAccess),
      commands: {
        enabled: Boolean(settings?.commands?.enabled),
        folder: settings?.commands?.folder || "",
        image: settings?.commands?.image || "",
        defaultImage: DEFAULT_IMAGE,
      },
      inDocker: isInDocker(),
    });
  } catch (error) {
    return sendError(res, "/api/settings", error, "The setting was not saved");
  }
}

export default withUser(handler, { adminOnly: true });
