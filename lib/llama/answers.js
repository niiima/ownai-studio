import { endAlways } from "../commands/approvals.js";
import { MAX_FILES } from "../files/fileRules.js";
import { putStep } from "../web/webSteps.js";

import { streamAnswer } from "./streamAnswer.js";

/*
 * Server only. The answers being generated, by chat id. They do not
 * depend on the page: it can be reloaded or closed, and the answer is
 * still saved. When the app itself stops, what was written of them is in
 * the draft of the chat, see lib/chat/draft.js.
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
    // Pictures it shows or makes, in the form of lib/files/fileRules.js.
    files: [],
    // Whether an image model is asked, see lib/images/makePicture.js.
    isPicture: false,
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
  const {
    job,
    isEditUnsaved,
    reasoning,
    content,
    web,
    commands,
    isPicture,
    part,
  } = answer;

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
    isPicture,
    part,
  });

  answer.watchers.add(watcher);

  return () => answer.watchers.delete(watcher);
}

// How often a growing text is written to the draft.
const DRAFT_INTERVAL = 2000;

/*
 * Keeps the draft of an answer up to date, one write at a time.
 *
 * write(draft), or write(null) to remove it. A draft that can't be
 * written must not end the answer.
 */
function keepDraft(answer, engine, write) {
  let timer = null;
  let writing = null;
  let isBehind = false;
  let isOver = false;

  const draft = () => ({
    job: { type: answer.job.type, messageId: answer.job.messageId },
    engine,
    reasoning: answer.reasoning,
    content: answer.content,
    web: answer.web,
    // approvalId lets a command run. It is of no use later.
    commands: answer.commands.map(({ approvalId, ...step }) => step),
  });

  const attempt = async (value) => {
    try {
      await write(value);
    } catch (error) {
      console.error("draft:", error);
    }
  };

  const update = () => {
    clearTimeout(timer);
    timer = null;

    if (writing) {
      isBehind = true;
      return;
    }

    isBehind = false;
    writing = attempt(draft()).then(() => {
      writing = null;
      if (isBehind && !isOver) update();
    });
  };

  return {
    // A step is written at once: a command can have changed files.
    changed(isStep) {
      if (isStep) update();
      else timer ??= setTimeout(update, DRAFT_INTERVAL);
    },

    // No more writes after this, so that the answer can be saved.
    async end() {
      isOver = true;
      clearTimeout(timer);
      await writing;
    },

    remove: () => attempt(null),
  };
}

// Commands can have changed files. So what ran is always saved, also
// without an answer, and also in place of one.
const hasRun = ({ commands }) =>
  commands.some(({ status }) => ["running", "done"].includes(status));

// The message to save for an answer that has ended.
const messageOf = (answer, { engine, cutOff }) => ({
  role: "assistant",
  content: answer.content,
  reasoning: answer.reasoning,
  // Without those that did not finish.
  web: answer.web.filter((step) => step.status !== "running"),
  commands: answer.commands.map(endCommand),
  // A draft has none.
  files: answer.files || [],
  engine,
  cutOff,
  replaceFrom:
    answer.job.type === "regenerate" ? answer.job.messageId : undefined,
});

const hasContent = ({ content, files }) =>
  Boolean(content.trim() || files?.length);

// Whether to save an answer. A broken one must not replace a complete one.
const isKept = (answer, isBroken) =>
  hasRun(answer) ||
  (hasContent(answer) && !(isBroken && answer.job.type === "regenerate"));

// The message for the draft of an answer that the app did not finish, or
// null when there is nothing to keep.
export const interruptedMessage = (draft) =>
  isKept(draft, true)
    ? {
        ...messageOf(draft, { engine: draft.engine, cutOff: "interrupted" }),
        timestamp: draft.savedAt,
      }
    : null;

function cutOffOf({ failure, reason, answer }) {
  if (failure) return "error";
  if (reason === "length") return "length";

  return hasContent(answer) ? null : "stopped";
}

// Why there is no whole answer, for the person, or null.
function noticeOf({ failure, keep, isStopped, answer }) {
  const { isPicture, isEditUnsaved, reasoning } = answer;

  if (failure) {
    return `${
      isPicture
        ? "The picture could not be made."
        : "The answer could not be completed."
    } ${failure.message}`;
  }

  if (keep) return null;

  if (isStopped) {
    const text = isPicture
      ? "Stopped before the picture was ready."
      : "Stopped before the answer started.";

    return isEditUnsaved ? `${text} Your edit was not saved.` : text;
  }

  return reasoning
    ? "The model used all its tokens for thinking and wrote no answer. Raise the response length or turn thinking off."
    : "The model returned an empty answer.";
}

/*
 * Runs a reserved answer until it is saved. Never throws.
 *
 * save(message): stores a message and returns { message, chat }.
 * saveDraft(draft): stores the answer so far, or removes it with null.
 *
 * Regenerate and edit replace saved messages only once there is
 * something to replace them with. A model server that is down must not
 * cost the user their conversation.
 *
 * Events: "reasoning" and "content" with the new text, "web" and
 * "commands" with a step that is new or has changed, "saved" with what
 * save returned, and at the end "done". A picture comes only with "saved".
 * "done" has a notice when there is no complete answer: { text, canRetry, isEditSaved }.
 */
export async function generate(
  answer,
  {
    payload,
    serverUrl,
    engine,
    save,
    saveDraft = async () => {},
    stream = streamAnswer,
  }
) {
  const { job, controller } = answer;
  const { signal } = controller;
  const draft = keepDraft(answer, engine, saveDraft);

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

      if (event.type === "file") {
        // One with the same name is an older look at the same thing.
        answer.files = [
          ...answer.files.filter(({ name }) => name !== event.file.name),
          event.file,
        ].slice(-MAX_FILES);

        continue;
      }

      if (event.step) {
        answer[event.type] = putStep(answer[event.type], event.step);
      } else {
        answer[event.type] += event.content;
      }

      emit(answer, event);
      draft.changed(Boolean(event.step));
    }
  } catch (error) {
    if (!signal.aborted) {
      console.error("generate:", error);
      failure = error;
    }
  }

  await draft.end();

  const keep = isKept(answer, Boolean(failure));
  let isSaved = false;

  if (keep) {
    try {
      // This also removes the draft, see addMessage.js.
      await saveAndTell(
        messageOf(answer, {
          engine,
          cutOff: cutOffOf({ failure, reason, answer }),
        }),
      );

      isSaved = true;
    } catch (error) {
      console.error("generate:", error);
      failure = error;
    }
  }

  if (!isSaved) await draft.remove();

  const text = noticeOf({
    failure,
    keep,
    isStopped: signal.aborted,
    answer,
  });

  // First, so that a new question can be asked on "done".
  release(answer);

  emit(answer, {
    type: "done",
    notice: text && {
      text,
      // A partial answer is saved: continue with Regenerate.
      canRetry: !isSaved,
      isEditSaved: job.type === "edit" && !answer.isEditUnsaved,
    },
  });
}
