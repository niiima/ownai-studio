import { dbConnect } from "../../config/db.js";
import ChatSession from "../../models/ChatSession.js";

import { findAnswer, interruptedMessage } from "../llama/answers.js";

import { addMessage } from "./addMessage.js";

/*
 * Server only. The draft of a chat is the answer that is being written.
 * It is there so that stopping the app in the middle does not lose it.
 *
 * Saves a draft, or removes it with null. The chat stays where it is in
 * the list: updatedAt does not change.
 */
export async function saveDraft(chatId, draft) {
  await dbConnect();

  await ChatSession.updateOne(
    { _id: chatId },
    draft
      ? { $set: { draft: { ...draft, savedAt: new Date() } } }
      : { $unset: { draft: 1 } },
  );
}

/*
 * Makes a message of a draft that nothing is writing any more, because
 * the app was stopped. Returns whether there was one.
 */
export async function recoverDraft(chatId) {
  await dbConnect();

  // Before the chat is read: an answer that ends removes its draft first.
  if (findAnswer(chatId)) return false;

  const chat = await ChatSession.findOne({
    _id: chatId,
    draft: { $type: "object" },
  });

  if (!chat || findAnswer(chatId)) return false;

  const { draft } = chat;
  const message = interruptedMessage(draft);

  // Two requests can come here at once. Only one of them may save it.
  chat.$where = { "draft.savedAt": draft.savedAt };

  try {
    const { problem } = message ? await addMessage(chat, message) : {};

    if (!message || problem) await saveDraft(chatId, null);
  } catch (error) {
    if (error.name !== "DocumentNotFoundError" && error.name !== "VersionError") {
      throw error;
    }
  }

  return true;
}
