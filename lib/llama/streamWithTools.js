import { roomForMessages } from "../chat/contextSize.js";
import { countFileTokens } from "../chat/countTokens.js";

import { streamFitted } from "./streamFitted.js";

// The part of the room that results can take. The rest is for the chat.
const SHARE_FOR_RESULTS = 0.65;

// What is left of an older result when there is no room.
const SHORT_RESULT = 600;

const CUT = "\n[The rest is left out, because it does not fit.]";

// What the model gets for a call that was not used.
export const INVALID_CALL =
  "This call was not valid, or there were too many at once.";

// How many of the newest messages with pictures the model still gets.
const MAX_PICTURES = 2;

const LEFT_OUT = "[A picture was here, which is left out now.]";

// By the part of a message. The server would not know the field.
const pictureTokens = new WeakMap();

/*
 * The pictures of a round, { name, data, tokens }. Chat templates take
 * images only from the user.
 */
const pictureMessage = (files) => ({
  role: "user",
  content: [
    {
      type: "text",
      text: `[This is not a message of the user. It is what the tools returned: ${files
        .map(({ name }) => `"${name}"`)
        .join(", ")}]`,
    },
    ...files.map(({ data, tokens }) => {
      const part = { type: "image_url", image_url: { url: data } };

      pictureTokens.set(part, tokens);

      return part;
    }),
  ],
});

const hasPicture = ({ content }) => Array.isArray(content);

function dropPictures(messages, kept) {
  const indexes = messages.flatMap((message, index) =>
    hasPicture(message) ? [index] : [],
  );

  const dropped = indexes.slice(0, Math.max(0, indexes.length - kept));

  return messages.map((message, index) =>
    dropped.includes(index) ? { role: message.role, content: LEFT_OUT } : message,
  );
}

function withInstructions(messages, text) {
  const [first, ...others] = messages;

  return first?.role === "system"
    ? [{ ...first, content: `${first.content}\n\n${text}` }, ...others]
    : [{ role: "system", content: text }, ...messages];
}

const tokensOfParts = (parts) =>
  parts.reduce(
    (sum, part) =>
      sum +
      (part.type === "text"
        ? countFileTokens(part.text)
        : (pictureTokens.get(part) ?? 0)),
    0,
  );

const tokensOf = (message) =>
  (hasPicture(message) ? tokensOfParts(message.content) : 0) +
  countFileTokens(
    `${hasPicture(message) ? "" : message.content || ""}${message.reasoning_content || ""}${
      message.tool_calls ? JSON.stringify(message.tool_calls) : ""
    }`,
  ) + 12;

const total = (messages) =>
  messages.reduce((sum, message) => sum + tokensOf(message), 0);

const shorten = (message, length) =>
  message.content.length > length + CUT.length
    ? { ...message, content: message.content.slice(0, length) + CUT }
    : message;

/*
 * Makes the results fit: leaves out all pictures but the newest, shortens
 * the oldest results, then the newest, and last leaves out that picture.
 */
export function fitResults(messages, room) {
  if (total(messages) <= room) return messages;

  const fitted = dropPictures(messages, 1);
  const newest = fitted.findLastIndex(({ role }) => role === "tool");

  for (const length of [SHORT_RESULT, 0]) {
    for (let index = 0; index < fitted.length; index += 1) {
      const over = total(fitted) - room;

      if (over <= 0) return fitted;

      const message = fitted[index];

      if (message.role !== "tool") continue;

      const isNewest = index === newest;
      const share = 1 - over / tokensOf(message);

      fitted[index] = shorten(
        message,
        isNewest && length
          ? Math.max(length, Math.floor(message.content.length * share * 0.95))
          : length,
      );
    }
  }

  return total(fitted) > room ? dropPictures(fitted, 0) : fitted;
}

function readArguments(text) {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return null;
  }
}

/*
 * Server only. Like streamFitted, for a model that can use tools while
 * it answers. The first argument also has the toolset:
 *
 *   tools              their descriptions, as llama.cpp takes them
 *   instructions(now)  text for the system prompt
 *   tokens             what both take in the context
 *   maxRounds          how often it can use them before it has to answer
 *   lastNote           what the model reads when it has to answer now
 *   use(calls, signal) runs calls, { name, args }, where args is null
 *                      when they were not JSON. Yields events of its own,
 *                      and returns what the model gets for each call: a
 *                      text, or { text, files } with pictures
 */
export async function* streamWithTools(
  { payload, messagesFor, maxContext = 256000, toolset, onContext },
  signal,
  serverUrl,
  stream = streamFitted,
) {
  const { tools, tokens, maxRounds, lastNote } = toolset;
  const guide = toolset.instructions(new Date());

  // What was said and found since the user's message.
  let work = [];

  const written = { reasoning: false, content: false };

  for (let round = 1; ; round += 1) {
    const isLast = round > maxRounds;
    const part = { reasoning: "", content: "" };

    const request = {
      payload: isLast ? payload : { ...payload, tools },
      maxContext,
      onContext,
      messagesFor: async (limit) => {
        const room =
          roomForMessages({
            maxContext: limit,
            maxReply: payload.max_tokens,
          }) - tokens;

        const results = fitResults(work, Math.floor(room * SHARE_FOR_RESULTS));

        return [
          ...withInstructions(
            await messagesFor(limit - tokens - total(results)),
            guide,
          ),
          ...results,
        ];
      },
    };

    let end;

    for await (const event of stream(request, signal, serverUrl)) {
      if (event.type === "end") {
        end = event;
        break;
      }

      // Apart from what was written before the tools were used.
      const gap = !part[event.type] && written[event.type] ? "\n\n" : "";

      part[event.type] += event.content;
      written[event.type] = true;

      yield { ...event, content: gap + event.content };
    }

    const { toolCalls, ...finished } = end;

    if (isLast || !toolCalls || end.reason === "length") {
      yield finished;
      return;
    }

    const calls = toolCalls.map((call) => ({
      ...call,
      args: readArguments(call.arguments),
    }));

    const results = yield* toolset.use(calls, signal);

    const texts = results.map((result) => result.text ?? result);
    const files = results.flatMap((result) => result.files ?? []);

    work = [
      // Older thoughts only take room.
      ...work.map(({ reasoning_content, ...message }) => message),
      {
        role: "assistant",
        content: part.content,
        ...(part.reasoning && { reasoning_content: part.reasoning }),
        tool_calls: calls.map(({ id, name, args }) => ({
          id,
          type: "function",
          // Templates fail on arguments that are not JSON.
          function: { name, arguments: JSON.stringify(args || {}) },
        })),
      },
      ...calls.map(({ id }, index) => ({
        role: "tool",
        tool_call_id: id,
        content:
          round === maxRounds && index === calls.length - 1
            ? `${texts[index]}\n\n${lastNote}`
            : texts[index],
      })),
      ...(files.length ? [pictureMessage(files)] : []),
    ];

    work = dropPictures(work, MAX_PICTURES);
  }
}
