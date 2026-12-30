import mongoose from "mongoose";

import { saveSummary } from "../../../../lib/chat/saveSummary";
import { sendError } from "../../../../lib/db/sendError";

// DELETE ?messageId=  undoes /compact: the model reads the messages again
export default async function handler(req, res) {
  const { chatId, messageId } = req.query;

  if (req.method !== "DELETE") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed",
    });
  }

  if (![chatId, messageId].every(mongoose.isObjectIdOrHexString)) {
    return res.status(400).json({
      success: false,
      message: "chatId and messageId are required",
    });
  }

  try {
    if (!(await saveSummary(chatId, messageId, null))) {
      return res.status(404).json({
        success: false,
        message: "This message no longer exists",
      });
    }

    return res.status(200).json({ success: true });
  } catch (error) {
    return sendError(
      res,
      "/api/chats/:chatId/summary",
      error,
      "Failed to undo the summary",
    );
  }
}
