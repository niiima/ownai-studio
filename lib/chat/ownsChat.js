import mongoose from "mongoose";

import ChatSession from "../../models/ChatSession.js";

// Server only. Needs an open database connection.
export const ownsChat = async (user, chatId) =>
  mongoose.isObjectIdOrHexString(chatId) &&
  Boolean(await ChatSession.exists({ _id: chatId, owner: user._id }));
