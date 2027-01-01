import { forgetContext, realContext } from "../../lib/llama/realContext";
import { serverOfModel } from "../../lib/llama/serverOfModel";
import { withUser } from "../../lib/auth/withUser.js";

/*
 * GET ?model=     { size }: the context its server really has, or null
 * DELETE ?model=  forgets it, after the server got a larger one
 */
async function handler(req, res) {
  const { model } = req.query;

  if (!["GET", "DELETE"].includes(req.method)) {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  if (typeof model !== "string" || !model) {
    return res.status(400).json({ success: false, error: "model is required" });
  }

  try {
    const url = await serverOfModel(model);

    if (req.method === "DELETE") await forgetContext(url, model);

    return res
      .status(200)
      .json({ success: true, size: await realContext(url, model) });
  } catch (error) {
    console.error("context:", error);

    return res.status(500).json({ success: false, error: error.message });
  }
}

export default withUser(handler);
