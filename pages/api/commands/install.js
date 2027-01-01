import { withUser } from "../../../lib/auth/withUser.js";
import {
  installPlans,
  readInstall,
  startInstall,
  stopInstall,
} from "../../../lib/commands/install.js";
import { loadCommandSettings } from "../../../lib/commands/settings.js";

/*
 * Installs the packages of a project in the folder for commands. This runs
 * their code, with internet, so an admin has to start it each time.
 *
 * GET                 { install, projects }
 * POST { dir, steps } starts it. steps are those that the admin saw
 * DELETE              stops it
 */
async function handler(req, res) {
  const refuse = (status, message) =>
    res.status(status).json({ success: false, message });

  if (!["GET", "POST", "DELETE"].includes(req.method)) {
    return refuse(405, "Method not allowed");
  }

  if (req.method === "DELETE") {
    stopInstall();

    return res.status(200).json({ success: true });
  }

  try {
    const { folder, image, problem } = await loadCommandSettings();

    if (problem) return refuse(409, problem);

    const projects = await installPlans(folder);

    if (req.method === "POST") {
      const { dir, steps } = req.body ?? {};
      const project = projects.find((one) => one.dir === dir);

      if (!project) return refuse(404, "There is nothing to install there.");

      // A command can have changed the project meanwhile.
      if (JSON.stringify(steps) !== JSON.stringify(project.steps)) {
        return refuse(409, "The project was changed. Look at the steps again.");
      }

      const started = await startInstall({
        folder,
        image,
        dir,
        steps: project.steps,
      });

      if (started.problem) return refuse(409, started.problem);
    }

    return res.status(200).json({
      success: true,
      install: readInstall(),
      projects,
    });
  } catch (error) {
    console.error("/api/commands/install:", error);

    return refuse(500, "The packages could not be installed.");
  }
}

export default withUser(handler, { adminOnly: true });
