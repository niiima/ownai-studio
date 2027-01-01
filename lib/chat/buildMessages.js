import { resultText } from "../commands/commandText.js";
import { imageReference } from "../images/imageData.js";

import { roomForMessages } from "./contextSize.js";
import { countFileTokens, countTokens } from "./countTokens.js";

// Role markers that the chat template adds around each message.
const TOKENS_PER_MESSAGE = 8;

// The lines around the text of a file, or in place of an image.
const TOKENS_PER_FILE = 40;

// With less room than this, an old message with files is dropped.
const MIN_FILE_TOKENS = 300;

// Characters of a command's output in later questions.
const MAX_OLD_OUTPUT = 2000;

const sum = (numbers) => numbers.reduce((total, item) => total + item, 0);

// A quote or a line break in a name must not end the opening line early.
const nameOf = (file) => file.name.replace(/["\r\n]+/g, " ");

function textOf(file, share) {
  const text =
    share < 1
      ? `${file.text.slice(0, Math.floor(file.text.length * share))}\n[The rest of this file is left out, because it does not fit.]`
      : file.text;

  return `<file name="${nameOf(file)}">\n${text}\n</file>`;
}

/*
 * A saved message in the form that llama.cpp takes. share is the part
 * of its text files that fits, from 0 to 1.
 */
function toModelMessage({ role, content, files = [] }, seesImages, share) {
  const images = files.filter((file) => file.kind === "image");

  const text = [
    ...files
      .filter((file) => file.kind === "text")
      .map((file) => textOf(file, share)),
    ...(seesImages
      ? []
      : images.map(
          (file) => `[Image "${nameOf(file)}", which you cannot see.]`
        )),
    content,
  ]
    .filter(Boolean)
    .join("\n\n");

  if (!seesImages || !images.length) return { role, content: text };

  return {
    role,
    content: [
      ...images.map((file) => ({
        type: "image_url",
        image_url: { url: imageReference(file) },
      })),
      ...(text ? [{ type: "text", text }] : []),
    ],
  };
}

/*
 * The commands of an answer, as the calls and results that they were.
 * As plain text, the model would learn to write such text itself
 * instead of running anything.
 */
const commandMessages = ({ commands = [] }, number) =>
  commands.flatMap((step, index) => {
    // Some chat templates want exactly nine letters and digits.
    const id = `c${String(number * 100 + index).padStart(8, "0")}`;

    return [
      {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id,
            type: "function",
            function: {
              name: "run_command",
              arguments: JSON.stringify({
                command: step.command,
                reason: step.reason || "",
              }),
            },
          },
        ],
      },
      {
        role: "tool",
        tool_call_id: id,
        content: resultText(step, MAX_OLD_OUTPUT),
      },
    ];
  });

// Whether there is something in a message for the model.
export const isRead = ({ content, files, commands }) =>
  Boolean(content || files?.length || commands?.length);

// What a message takes, apart from the text in its files. Counted once.
const sizes = new WeakMap();

function sizeOf(message) {
  if (!sizes.has(message)) {
    const { content = "", files = [], commands = [] } = message;

    const tokensIn = (kind) =>
      sum(
        files
          .filter((file) => file.kind === kind)
          .map((file) => file.tokens ?? countFileTokens(file.text || "")),
      );

    sizes.set(message, {
      text:
        countTokens(content) +
        TOKENS_PER_MESSAGE +
        files.length * TOKENS_PER_FILE +
        sum(
          commands.map(
            (step) =>
              countFileTokens(
                `${step.command}${step.reason || ""}${resultText(step, MAX_OLD_OUTPUT)}`,
              ) +
              4 * TOKENS_PER_MESSAGE,
          ),
        ),
      images: tokensIn("image"),
      inFiles: tokensIn("text"),
    });
  }

  return sizes.get(message);
}

const SUMMARY_START =
  "This is a summary of the earlier part of this conversation, which is not shown any more:";

/*
 * What the model reads of a chat: only what follows its newest summary,
 * see lib/llama/compact.js. The summary goes with the instructions,
 * because a conversation has to start with the user.
 */
function sinceSummary(messages) {
  const index = messages.findLastIndex((message) => message.summary?.content);

  return {
    summary:
      index === -1
        ? ""
        : `${SUMMARY_START}\n\n${messages[index].summary.content}`,
    recent: messages.slice(index + 1),
  };
}

/*
 * Drops the oldest messages so that the conversation and the reply
 * fit in the model's context.
 *
 * System messages, the summary and the newest message are always kept.
 * Of a message with text files that are too long, the beginning of the
 * files is kept.
 *
 * Messages are { role, content, files, commands, summary }, see
 * lib/files/fileRules.js and models/ChatSession.js.
 *
 * Returns:
 *   messages     for the model. Saved images still have to be put in,
 *                see fillImages
 *   leftOut      how many messages did not fit
 *   isShortened  whether a file did not fit
 *   tokens       { instructions, summary, messages }, as estimates
 */
export function fitMessages({
  messages,
  maxContext,
  maxReply,
  seesImages = true,
}) {
  const system = messages.filter((message) => message.role === "system");

  const { summary, recent } = sinceSummary(
    messages.filter((message) => message.role !== "system"),
  );

  const history = recent.filter(isRead);

  const tokens = {
    instructions: sum(system.map((message) => sizeOf(message).text)),
    summary: summary ? countTokens(summary) + TOKENS_PER_MESSAGE : 0,
    messages: 0,
  };

  let available =
    roomForMessages({ maxContext, maxReply }) -
    tokens.instructions -
    tokens.summary;

  let isShortened = false;

  // What the model gets for each message: several with commands.
  const kept = [];

  for (let index = history.length - 1; index >= 0; index -= 1) {
    const message = history[index];
    const { text, images, inFiles } = sizeOf(message);
    const isNewest = index === history.length - 1;

    const fixed = text + (seesImages ? images : 0);
    const room = Math.max(0, available - fixed);
    const fits = fixed + inFiles <= available;

    if (!fits && !isNewest && (!inFiles || room < MIN_FILE_TOKENS)) break;

    // Tokens are not spread evenly over a text, so cut a bit more.
    const share = fits || !inFiles ? 1 : (room / inFiles) * 0.95;

    kept.unshift([
      ...commandMessages(message, index),
      ...(message.content || message.files?.length
        ? [toModelMessage(message, seesImages, share)]
        : []),
    ]);

    if (share < 1) isShortened = true;

    tokens.messages += fixed + Math.min(inFiles, room);
    available -= fixed + Math.min(inFiles, room);
  }

  // Some chat templates (Gemma) reject a conversation that starts
  // with an assistant message.
  while (kept.length > 1 && kept[0][0].role === "assistant") {
    kept.shift();
  }

  const [first, ...others] = system.map(({ role, content }) => ({
    role,
    content,
  }));

  return {
    messages: [
      ...(first || summary
        ? [
            {
              role: "system",
              content: [first?.content, summary].filter(Boolean).join("\n\n"),
            },
          ]
        : []),
      ...others,
      ...kept.flat(),
    ],
    leftOut: history.length - kept.length,
    isShortened,
    tokens,
  };
}

export const buildMessages = (request) => fitMessages(request).messages;
