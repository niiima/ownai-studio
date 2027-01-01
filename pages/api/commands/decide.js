import { withUser } from "../../../lib/auth/withUser.js";
import { sessionId } from "../../../lib/auth/sessions.js";
import { decide } from "../../../lib/commands/approvals.js";
import { findAnswer } from "../../../lib/llama/answers.js";

/*
 * POST { chatId, id, approve, always }: allows or refuses a command that
 * waits. always: "answer" or "chat", to allow the next ones too.
 * Only for admins, and only in their own chats. The command itself is
 * not sent: the server has it.
 */
function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed",
    });
  }

  const { chatId, id, approve, always } = req.body || {};

  if (
    typeof chatId !== "string" ||
    typeof id !== "string" ||
    typeof approve !== "boolean" ||
    ![undefined, "answer", "chat"].includes(always)
  ) {
    return res.status(400).json({
      success: false,
      message: "chatId, id and approve are required",
    });
  }

  const isOwn = findAnswer(chatId)?.owner === String(req.user._id);

  const remember = always && { scope: always, sessionId: sessionId(req) };

  if (!isOwn || !decide({ chatId, id, isApproved: approve, remember })) {
    return res.status(404).json({
      success: false,
      message: "This command does not wait any more.",
    });
  }

  return res.status(200).json({ success: true });
}

export default withUser(handler, { adminOnly: true });
