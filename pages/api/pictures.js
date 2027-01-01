import { withUser } from "../../lib/auth/withUser.js";
import { pictureServer } from "../../lib/images/pictureServer.js";

// ?model= → { models: { create, edit } }, the image models for a chat
// with this model. See readPictureModels.
async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed",
    });
  }

  const { models } = await pictureServer(req.query.model);

  return res.status(200).json({ success: true, models });
}

export default withUser(handler);
