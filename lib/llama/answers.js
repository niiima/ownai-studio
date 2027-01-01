import { endAlways } from "../commands/approvals.js";
import { putStep } from "../web/webSteps.js";

import { streamAnswer } from "./streamAnswer.js";

/*
 * Server only. The answers being generated, by chat id. They do not
 * depend on the page: it can be reloaded or closed, and the answer is
 * still saved. They are lost only when the app itself stops.
 *
 * Global, because "next dev" loads this file again after a change.
 */
const running = (globalThis.llamaChatAnswers ??= new Map());

// owner: the id of a user, as text.
const answersOf = (owner) =>
  [...running.values()].filter((answer) => answer.owner === owner);

export const answeringChatIds = (owner) =>
  answersOf(owner).map(({ chatId }) => chatId);

export const findAnswer = (chatId) => running.get(chatId);

/*
 * Reserves the chat for one answer, or returns null when it has one
 * already. Follow with generate() or release().
 *
 * job:
 *   { type: "answer" }                 answer the last message
 *   { type: "regenerate", messageId }  replace an answer
 *   { type: "edit", messageId, content, files }
 *   { type: "compact", messageId, focus }  see compact.js
 */
export function reserveAnswer(chatId, job, owner) {
  if (running.has(chatId)) return null;

  const answer = {
    chatId,
    owner,
    job,
    controller: new AbortController(),
    // An edited message is saved when its answer starts.
    isEditUnsaved: job.type === "edit",
    reasoning: "",
    content: "",
    // Searches and pages, see lib/web/streamWithWeb.js.
    web: [],
    // Commands that were asked for, see lib/commands/commandToolset.js.
    commands: [],
    // The request that /compact is at. A long chat takes several.
    part: 0,
    watchers: new Set(),
  };

  running.set(chatId, answer);

  return answer;
}

export function release(answer) {
  if (running.get(answer.chatId) !== answer) return;

  running.delete(answer.chatId);
  endAlways(answer.chatId, "answer");
}

export function stopAnswer(chatId) {
  const answer = running.get(chatId);

  answer?.controller.abort();

  return Boolean(answer);
}

export const stopAnswersOf = (owner) =>
  answersOf(owner).forEach(({ chatId }) => stopAnswer(chatId));

// What is kept of a command that Stop or an error ended.
function endCommand(step) {
  if (step.status === "waiting") {
    return { ...step, status: "failed", problem: "It did not run." };
  }

  return step.status === "running" ? { ...step, status: "stopped" } : step;
}

export function emit(answer, event) {
  answer.watchers.forEach((watcher) => watcher(event));
}

/*
 * Calls watcher with a "start" event that holds the answer so far, then
 * with every new event. Returns a function that ends it.
 */
export function watchAnswer(answer, watcher) {
  const { job, isEditUnsaved, reasoning, content, web, commands, part } = answer;

  watcher({
    type: "start",
    job:
      isEditUnsaved || ["regenerate", "compact"].includes(job.type)
        ? job
        : { type: "answer" },
    reasoning,
    content,
    web,
    commands,
    part,
  });

  answer.watchers.add(watcher);

  return () => answer.watchers.delete(watcher);
}

function cutOffOf({ failure, reason, content }) {
  if (failure) return "error";
  if (reason === "length") return "length";

  return content.trim() ? null : "stopped";
}

/*
 * Runs a reserved answer until it is saved. Never throws.
 *
 * save(message): stores a message and returns { message, chat }.
 *
 * Regenerate and edit replace saved messages only once there is
 * something to replace them with. A model server that is down must not
 * cost the user their conversation.
 *
 * Events: "reasoning" and "content" with the new text, "web" and
 * "commands" with a step that is new or has changed, "saved" with what
 * save returned, and at the end "done". That has a notice when there is
 * no complete answer: { text, canRetry, isEditSaved }.
 */
export async function generate(
  answer,
  { payload, serverUrl, engine, save, stream = streamAnswer }
) {
  const { job, controller } = answer;
  const { signal } = controller;
  const isRegenerate = job.type === "regenerate";

  let failure = null;
  let reason = null;

  const saveAndTell = async (message) => {
    const saved = await save(message);

    emit(answer, { type: "saved", replaceFrom: message.replaceFrom, ...saved });
  };

  try {
    for await (const event of stream(payload, signal, serverUrl)) {
      if (event.type === "end") {
        reason = event.reason;
        break;
      }

      if (answer.isEditUnsaved) {
        await saveAndTell({
          role: "user",
          content: job.content,
          files: job.files,
          replaceFrom: job.messageId,
        });

        answer.isEditUnsaved = false;
      }

      if (event.step) {
        answer[event.type] = putStep(answer[event.type], event.step);
      } else {
        answer[event.type] += event.content;
      }

      emit(answer, event);
    }
  } catch (error) {
    if (!signal.aborted) {
      console.error("generate:", error);
      failure = error;
    }
  }

  const { reasoning, content, web, isEditUnsaved } = answer;

  // Commands can have changed files. So what ran is always saved, also
  // without an answer, and also in place of one.
  const hasRun = answer.commands.some(({ status }) =>
    ["running", "done"].includes(status),
  );

  const commands = answer.commands.map(endCommand);

  // A broken answer must not replace a complete one.
  const keep = hasRun || (content.trim() && !(failure && isRegenerate));
  let isSaved = false;

  if (keep) {
    try {
      await saveAndTell({
        role: "assistant",
        content,
        reasoning,
        // Without those that Stop ended.
        web: web.filter((step) => step.status !== "running"),
        commands,
        engine,
        cutOff: cutOffOf({ failure, reason, content }),
        replaceFrom: isRegenerate ? job.messageId : undefined,
      });

      isSaved = true;
    } catch (error) {
      console.error("generate:", error);
      failure = error;
    }
  }

  let text = null;

  if (failure) {
    text = `The answer could not be completed. ${failure.message}`;
  } else if (!keep && signal.aborted) {
    text = isEditUnsaved
      ? "Stopped before the answer started. Your edit was not saved."
      : "Stopped before the answer started.";
  } else if (!keep) {
    text = reasoning
      ? "The model used all its tokens for thinking and wrote no answer. Raise the response length or turn thinking off."
      : "The model returned an empty answer.";
  }

  // First, so that a new question can be asked on "done".
  release(answer);

  emit(answer, {
    type: "done",
    notice: text && {
      text,
      // A partial answer is saved: continue with Regenerate.
      canRetry: !isSaved,
      isEditSaved: job.type === "edit" && !isEditUnsaved,
    },
  });
}
