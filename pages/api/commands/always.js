import { withUser } from "../../../lib/auth/withUser.js";
import { alwaysScope, endAlways } from "../../../lib/commands/approvals.js";
import { ownsChat } from "../../../lib/chat/ownsChat.js";

/*
 * Whether the commands of a chat run without asking. Turned on with an
 * approval, see decide.js.
 *
 * GET ?chatId=     { scope }: "answer", "chat" or null
 * DELETE ?chatId=  asks for every command again
 */
async function handler(req, res) {
  const { chatId } = req.query;

  if (!["GET", "DELETE"].includes(req.method)) {
    return res.status(405).json({
      success: false,
      message: "Method not allowed",
    });
  }

  if (!(await ownsChat(req.user, chatId))) {
    return res.status(404).json({ success: false, message: "Chat not found" });
  }

  if (req.method === "DELETE") endAlways(chatId);

  return res.status(200).json({ success: true, scope: alwaysScope(chatId) });
}

export default withUser(handler, { adminOnly: true });
