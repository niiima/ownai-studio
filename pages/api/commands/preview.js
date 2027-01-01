import { isFromThisComputer } from "../../../lib/auth/request.js";
import { withUser } from "../../../lib/auth/withUser.js";
import {
  readPreview,
  startPreview,
  stopPreview,
} from "../../../lib/commands/preview.js";
import { previewTargets } from "../../../lib/commands/previewTargets.js";
import { loadCommandSettings } from "../../../lib/commands/settings.js";

/*
 * Runs what is in the folder for commands, to look at it. Only for admins
 * on this computer: nobody else can open the page.
 *
 * GET          { preview, targets }
 * POST { dir } starts one of the targets, and answers when it is open
 * DELETE       stops it, also while it starts
 */
async function handler(req, res) {
  const refuse = (status, message) =>
    res.status(status).json({ success: false, message });

  if (!["GET", "POST", "DELETE"].includes(req.method)) {
    return refuse(405, "Method not allowed");
  }

  if (!isFromThisComputer(req)) {
    return refuse(403, "A preview only works on the computer that the app runs on.");
  }

  if (req.method === "DELETE") {
    stopPreview();

    return res.status(200).json({ success: true, preview: null });
  }

  try {
    const { folder, image, problem } = await loadCommandSettings();

    if (problem) return refuse(409, problem);

    const targets = await previewTargets(folder);

    if (req.method === "POST") {
      // Only the name is sent. What runs is read from the folder.
      const target = targets.find(({ dir }) => dir === req.body?.dir);

      if (!target) return refuse(404, "There is nothing to preview there.");

      await startPreview({ folder, image, ...target });
    }

    return res.status(200).json({
      success: true,
      preview: readPreview(),
      targets,
    });
  } catch (error) {
    console.error("/api/commands/preview:", error);

    return refuse(500, "The preview could not be started.");
  }
}

export default withUser(handler, { adminOnly: true });
