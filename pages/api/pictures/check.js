import { withUser } from "../../../lib/auth/withUser.js";
import { checkImageServer } from "../../../lib/images/pictureServer.js";
import {
  canMakePictures,
  readModelIds,
  readPictureModels,
} from "../../../lib/images/pictures.js";
import { serverUrl } from "../../../lib/llama/server.js";

// { address } → { ids, tells }: the models of the image server at that
// address, and whether it tells by itself what they make.
async function handler(req, res) {
  // POST, so that another website cannot make the app call an address.
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed",
    });
  }

  const url = serverUrl(req.body?.address);

  if (!url) {
    return res.status(400).json({
      success: false,
      message: "This is not a server address.",
    });
  }

  try {
    const reply = await checkImageServer(url);
    const told = readPictureModels(reply);
    const tells = canMakePictures(told);

    return res.status(200).json({
      success: true,
      tells,
      ids: tells
        ? [...told.create, ...told.edit].map(({ key }) => key)
        : readModelIds(reply),
    });
  } catch (error) {
    return res.status(502).json({ success: false, message: error.message });
  }
}

export default withUser(handler, { adminOnly: true });
