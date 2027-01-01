import mongoose from "mongoose";

import ChatSession from "../../models/ChatSession.js";
import Image from "../../models/Image.js";

import { fromDataUrl, toDataUrl } from "./imageData.js";

// Server only. These need an open database connection.

// image: { type, data }. Returns its id.
export async function saveImage({ type, data }, { chatId, owner }) {
  const { _id } = await Image.create({ type, data, chatId, owner });

  return _id;
}

export const deleteImages = (ids) => Image.deleteMany({ _id: { $in: ids } });

/*
 * Deletes the images of chats that are gone. A chat that is still there,
 * because it was moved out of a project a moment ago, keeps its images.
 */
export async function deleteImagesOfChats(chatIds) {
  const left = await ChatSession.find({ _id: { $in: chatIds } }, { _id: 1 }).lean();
  const kept = new Set(left.map(({ _id }) => String(_id)));

  await Image.deleteMany({
    chatId: { $in: chatIds.filter((id) => !kept.has(String(id))) },
  });
}

/*
 * Moves the images that messages of a chat hold themselves into documents
 * of their own. Changes the messages, and returns the new ids, so that
 * they can be deleted when the chat is not saved.
 */
export async function moveImagesOut(chat) {
  const ids = [];

  try {
    for (const message of chat.messages) {
      for (const file of message.files || []) {
        const image = file.kind === "image" && file.data && fromDataUrl(file.data);

        if (!image) continue;

        file.imageId = await saveImage(image, { chatId: chat._id, owner: chat.owner });
        file.data = undefined;
        ids.push(file.imageId);
      }
    }
  } catch (error) {
    await deleteImages(ids);
    throw error;
  }

  return ids;
}

// Whether all of these are images of this chat.
export async function areImagesOf(chat, ids) {
  const different = [...new Set(ids.map(String))];

  return (
    !different.length ||
    (await Image.countDocuments({
      _id: { $in: different },
      chatId: chat._id,
      owner: chat.owner,
    })) === different.length
  );
}

// For fillImages. Ids come from the browser, so only images of the user.
export const imageLoader = (owner) => async (ids) => {
  const images = await Image.find({
    _id: { $in: ids.filter((id) => mongoose.isObjectIdOrHexString(id)) },
    owner,
  }).lean();

  return new Map(
    images.map(({ _id, type, data }) => [
      String(_id),
      toDataUrl({ type, data: data.buffer ?? data }),
    ]),
  );
};
