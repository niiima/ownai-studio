import mongoose from "mongoose";

import Image from "../../../models/Image.js";

import { sendError } from "../../../lib/db/sendError.js";
import { IMAGE_TYPES } from "../../../lib/images/imageData.js";
import { withUser } from "../../../lib/auth/withUser.js";

export const config = { api: { responseLimit: false } };

// GET  an image of a message of this user
async function handler(req, res) {
  const { imageId } = req.query;

  if (req.method !== "GET") {
    return res.status(405).json({ success: false, message: "Method not allowed" });
  }

  const notFound = () =>
    res.status(404).json({ success: false, message: "Image not found" });

  if (!mongoose.isObjectIdOrHexString(imageId)) return notFound();

  try {
    const own = { _id: imageId, owner: req.user._id };
    const tag = `"${imageId}"`;

    // Asked for again each time, so that it is gone after signing out. An
    // image never changes, so its bytes are sent only once.
    res.setHeader("Cache-Control", "private, no-cache");
    res.setHeader("ETag", tag);

    if (req.headers["if-none-match"] === tag && (await Image.exists(own))) {
      return res.status(304).end();
    }

    const image = await Image.findOne(own);

    if (!image || !IMAGE_TYPES.includes(image.type)) {
      res.removeHeader("ETag");
      return notFound();
    }

    res.setHeader("Content-Type", image.type);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");

    // send() would put an ETag of its own.
    return res.status(200).end(image.data);
  } catch (error) {
    res.removeHeader("ETag");
    return sendError(res, "/api/images/:imageId", error, "The image could not be loaded");
  }
}

export default withUser(handler);
