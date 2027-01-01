import { withUser } from "../../../lib/auth/withUser.js";
import { dockerProblem } from "../../../lib/commands/docker.js";
import { loadCommandSettings } from "../../../lib/commands/settings.js";

// GET: { problem } says why commands can't run now, or is null.
async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed",
    });
  }

  try {
    const { problem, image } = await loadCommandSettings();

    return res.status(200).json({
      success: true,
      problem: problem || (await dockerProblem(image)),
    });
  } catch (error) {
    console.error("GET /api/commands/check:", error);

    return res.status(500).json({
      success: false,
      message: "Docker was not checked",
    });
  }
}

export default withUser(handler, { adminOnly: true });
