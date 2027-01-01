import { fitMessages, isRead } from "./buildMessages.js";
import {
  COMMAND_TOOLS_TOKENS,
  reservedForReply,
  roomForMessages,
  WEB_TOOLS_TOKENS,
} from "./contextSize.js";

export { countTokens } from "./countTokens.js";

/*
 * How much of the model's context the next question of a chat takes, with
 * the same rules as the request itself. All numbers are estimates.
 *
 * messages: those on screen. system: the joined instructions.
 *
 * Load this file only when it is needed: the tokenizer is large.
 */
export function contextUse({
  messages,
  system,
  maxContext,
  maxReply,
  webAccess,
  runCommands,
}) {
  const extra = runCommands
    ? COMMAND_TOOLS_TOKENS
    : webAccess
      ? WEB_TOOLS_TOKENS
      : 0;

  const { leftOut, isShortened, tokens } = fitMessages({
    messages: [
      ...(system ? [{ role: "system", content: system }] : []),
      ...messages,
    ],
    // The tools take their room from the messages.
    maxContext: maxContext - extra,
    maxReply,
  });

  const history = messages.slice(
    messages.findLastIndex((message) => message.summary?.content) + 1,
  );

  return {
    size: maxContext,
    reply: reservedForReply({ maxContext: maxContext - extra, maxReply }),
    room: roomForMessages({ maxContext: maxContext - extra, maxReply }) + extra,
    instructions: tokens.instructions + extra,
    summary: tokens.summary,
    messages: tokens.messages,
    leftOut,
    isShortened,
    // The first message that the model still reads.
    firstRead: leftOut
      ? history.filter(isRead)[leftOut]?._id
      : undefined,
  };
}

// How full it is, from 0 to 100. draft: the tokens being written.
export function percentUsed(use, draft = 0) {
  if (use.leftOut) return 100;

  const used = use.instructions + use.summary + use.messages + draft;

  return Math.min(100, Math.round((used / Math.max(1, use.room)) * 100));
}
