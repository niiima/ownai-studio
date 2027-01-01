import mongoose from "mongoose";

/*
 * An image of a chat. Apart from the chat itself, because MongoDB takes
 * up to 16 MB for each document. Messages have its id, see imageId in
 * ChatSession.js. Older messages can still hold the image themselves.
 *
 * An image never changes, and belongs to one chat.
 */
const ImageSchema = new mongoose.Schema({
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },

  chatId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "ChatSession",
    required: true,
    index: true,
  },

  // One of IMAGE_TYPES in lib/images/imageData.js.
  type: { type: String, required: true },

  data: { type: Buffer, required: true },

  createdAt: { type: Date, default: Date.now },
});

const Image = mongoose.models.Image || mongoose.model("Image", ImageSchema);

export default Image;
