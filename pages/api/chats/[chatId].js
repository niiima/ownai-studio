import { dbConnect } from "../../../config/db.js";
import ChatSession from "../../../models/ChatSession.js";
import mongoose from "mongoose";
import { recoverDraft } from "../../../lib/chat/draft.js";
import { projectExists } from "../../../lib/projects/projectExists.js";
import { deleteImagesOfChats } from "../../../lib/images/images.js";
import { stopAnswer } from "../../../lib/llama/answers.js";
import { sendError } from "../../../lib/db/sendError.js";
import { withUser } from "../../../lib/auth/withUser.js";

async function handler(req, res) {
  const { chatId } = req.query;
  const own = { _id: chatId, owner: req.user._id };

  if (!chatId) {
    return res.status(400).json({
      success: false,
      message: "chatId is required",
    });
  }

  if (!mongoose.Types.ObjectId.isValid(chatId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid chat ID",
    });
  }

  try {
    await dbConnect();

    // ==========================================
    // GET CHAT
    // GET /api/chats/:chatId
    // ==========================================

    if (req.method === "GET") {
      let chat = await ChatSession.findOne(own).lean();

      if (chat?.draft && (await recoverDraft(chatId))) {
        chat = await ChatSession.findOne(own).lean();
      }

      if (chat) delete chat.draft;

      if (!chat) {
        return res.status(404).json({
          success: false,
          code: "chat_not_found",
          message: "Chat not found",
        });
      }

      return res.status(200).json({
        success: true,
        chat,
      });
    }

    // ==========================================
    // PATCH CHAT
    // PATCH /api/chats/:chatId
    // ==========================================

    if (req.method === "PATCH") {
      const body = req.body || {};

      const update = {};

      // updatedAt stays: only a new message makes an old chat recent.

      // ------------------------------------------
      // Title
      // ------------------------------------------

      if (typeof body.title === "string") {
        update.title = body.title.trim() || "New Chat";
      }

      // ------------------------------------------
      // Pinned
      // ------------------------------------------

      if (typeof body.pinned === "boolean") {
        update.pinned = body.pinned;
      }

      // ------------------------------------------
      // Archived
      // ------------------------------------------

      if (typeof body.archived === "boolean") {
        update.archived = body.archived;
      }

      // ------------------------------------------
      // Project (null takes the chat out of it)
      // ------------------------------------------

      if (body.projectId !== undefined) {
        if (
          body.projectId !== null &&
          !(await projectExists(body.projectId, req.user._id))
        ) {
          return res.status(400).json({
            success: false,
            message: "Project not found",
          });
        }

        update.projectId = body.projectId;
      }

      // ------------------------------------------
      // Current engine
      // ------------------------------------------

      if (
        typeof body.currentEngine === "string" &&
        body.currentEngine.trim()
      ) {
        update.currentEngine = body.currentEngine.trim();
      }

      // ------------------------------------------
      // Settings
      // ------------------------------------------

      if (
        body.settings &&
        typeof body.settings === "object"
      ) {
        // One by one, so that two changes at once are both saved.
        for (const [key, value] of Object.entries(body.settings)) {
          if (ChatSession.schema.path("settings").schema.path(key)) {
            update[`settings.${key}`] = value;
          }
        }
      }

      const chat =
        await ChatSession.findOneAndUpdate(
          own,
          {
            $set: update,
          },
          {
            returnDocument: "after",
            runValidators: true,
            // They can be megabytes, and have not changed.
            projection: { messages: 0, draft: 0 },
          }
        ).lean();

      if (!chat) {
        return res.status(404).json({
          success: false,
          message: "Chat not found",
        });
      }

      return res.status(200).json({
        success: true,
        chat,
      });
    }

    // ==========================================
    // DELETE CHAT
    // DELETE /api/chats/:chatId
    // ==========================================

    if (req.method === "DELETE") {
      const deleted =
        await ChatSession.findOneAndDelete(own);

      if (!deleted) {
        return res.status(404).json({
          success: false,
          message: "Chat not found",
        });
      }

      // Nobody can read the rest of its answer.
      stopAnswer(chatId);

      await deleteImagesOfChats([chatId]);

      return res.status(200).json({
        success: true,
      });
    }

    return res.status(405).json({
      success: false,
      message: "Method not allowed",
    });
  } catch (error) {
    return sendError(
      res,
      `/api/chats/${chatId}`,
      error,
      "Failed to process chat request"
    );
  }
}

export default withUser(handler);
