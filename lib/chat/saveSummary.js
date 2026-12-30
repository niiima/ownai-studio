import { dbConnect } from "../../config/db.js";
import ChatSession from "../../models/ChatSession.js";

/*
 * Server only. Saves a summary with the last message that it covers, or
 * takes it away with null. The messages themselves stay. When one of
 * them is edited, the summary goes with the messages after it.
 *
 * Returns whether the message is still there.
 */
export async function saveSummary(chatId, messageId, summary) {
  await dbConnect();

  const { matchedCount } = await ChatSession.updateOne(
    { _id: chatId, "messages._id": messageId },
    { $set: { "messages.$.summary": summary } },
    { runValidators: true },
  );

  return matchedCount > 0;
}
