import {
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import ChatContext from "../context/ChatContext";

import { contextOf } from "../lib/chat/contextSize";
import { readPictureRequest } from "../lib/images/pictures";
import { instructionsOf } from "../lib/chat/buildSystemPrompt";
import { readCompletion } from "../lib/chat/readCompletion";
import { putStep } from "../lib/web/webSteps";
import { logError } from "../lib/logError";
import { sendJson } from "../lib/sendJson";

import { chosenPictureModels } from "./usePictures";

// Drawing every token separately is slow in long answers.
const DRAW_INTERVAL = 50;

const ANSWER_API = "/api/generate-chat-completion";

const answerOf = (chatId) =>
  `${ANSWER_API}?chatId=${encodeURIComponent(chatId)}`;

/*
 * The answers. The server generates and saves them, see
 * lib/llama/answers.js, and this shows them. So an answer goes on when
 * the chat leaves the screen or the page is closed, and is picked up
 * again after a reload.
 *
 * Each chat can have one at a time. Two chats can be answered together:
 * a model server that does one at a time lets the second one wait.
 *
 * source, the first argument of the actions, is what usePane returns:
 * the chat, its messages, its model and its settings.
 */
export default function useChat() {
  const { saveMessage, showSavedMessage, refreshChat } =
    useContext(ChatContext);

  /*
   * The answers being generated, by chat id and oldest first. They are
   * kept apart from the saved messages until generation ends. An entry
   * is null until the user's own message is saved, then:
   *
   *   replaceFrom  message on screen that it replaces, with
   *                everything after it
   *   edited       { content, files }, not saved yet
   *   reasoning, content, web, commands
   *   isPicture    an image model makes it, see lib/images/pictures.js
   *   isCompacting, part   for /compact, instead of an answer
   */
  const [streams, setStreams] = useState({});

  // Why there is no (complete) answer, by chat id: { text, job }
  const [notices, setNotices] = useState({});

  // After Stop, by chat id, until the answer ends: { problem }, which is
  // empty while the server is stopping it.
  const [stops, setStops] = useState({});

  // For each entry in streams: { isStopped, controller }. The controller
  // ends the reading, not the answer.
  const readers = useRef(new Map());

  const setStream = (chatId, stream) =>
    setStreams((previous) => ({
      ...previous,
      [chatId]: stream,
    }));

  const setNotice = (chatId, notice) =>
    setNotices((previous) => ({
      ...previous,
      [chatId]: notice,
    }));

  // ==========================================
  // REQUEST
  // ==========================================

  const buildRequest = (source, history) => {
    const { engine, AIstate } = source;
    const { maxContext, maxReply } = contextOf(source);

    const system = instructionsOf(source);

    return {
      model: engine.key,

      messages: [
        ...(system
          ? [{ role: "system", content: system }]
          : []),
        ...history.map(({ role, content, files, commands, summary }) => ({
          role,
          content,
          files,
          commands,
          summary: summary && { content: summary.content },
        })),
      ],

      temperature:
        AIstate.temperature ??
        engine.temperature ??
        0.6,

      top_p:
        AIstate.top_p ?? engine.top_p ?? 0.95,

      top_k:
        AIstate.top_k ?? engine.top_k ?? 40,

      frequency_penalty:
        AIstate.frequency_penalty ?? 0,

      presence_penalty:
        AIstate.presence_penalty ?? 0,

      max_tokens: maxReply,

      // Used by our API to trim old messages.
      max_context: maxContext,

      // Lets the model search the web and read pages.
      web_access: source.webAccess,

      // Lets the model ask to run commands.
      run_commands: source.runCommands,

      // For a message that starts with /image.
      image_models: chosenPictureModels(),

      stream: true,

      chat_template_kwargs: {
        enable_thinking: source.enableThinking,
      },
    };
  };

  // ==========================================
  // READ AN ANSWER
  // ==========================================

  const setStop = (chatId, state) =>
    setStops((previous) => ({ ...previous, [chatId]: state }));

  const requestStop = async (chatId) => {
    try {
      await sendJson(answerOf(chatId), "DELETE", undefined, "It was not stopped");
    } catch (error) {
      logError("stop:", error);
      setStop(chatId, { problem: `${error.message} Try Stop again.` });
    }
  };

  // Shows an answer until it is done. Returns the last event.
  const follow = async (chatId, response, reader) => {
    let stream = {};
    let drawnAt = 0;
    let savedAnswer = null;

    const draw = () => {
      drawnAt = Date.now();
      setStream(chatId, stream);
    };

    for await (const event of readCompletion(response)) {
      if (event.type === "done") {
        if (savedAnswer) showSavedMessage(chatId, savedAnswer);

        return event;
      }

      if (event.type === "start") {
        const { type, messageId, content, files } = event.job;

        stream = {
          replaceFrom: ["answer", "compact"].includes(type)
            ? undefined
            : messageId,
          edited: type === "edit" ? { content, files } : undefined,
          reasoning: event.reasoning,
          content: event.content,
          web: event.web,
          commands: event.commands,
          isPicture: event.isPicture,
          isCompacting: type === "compact",
          part: event.part,
        };

        // Stop was pressed before the server knew this answer.
        if (reader.isStopped) requestStop(chatId);

        draw();
      } else if (event.type === "saved" && event.message.role === "user") {
        // The edited message. Its answer is still to come.
        showSavedMessage(chatId, event);

        stream = { ...stream, replaceFrom: undefined, edited: undefined };

        draw();
      } else if (event.type === "saved") {
        // "done" follows at once. Until then it would be there twice.
        savedAnswer = event;
      } else if (event.type === "part") {
        stream = { ...stream, part: event.part };

        draw();
      } else if (event.step) {
        stream = {
          ...stream,
          [event.type]: putStep(stream[event.type], event.step),
        };

        draw();
      } else {
        stream = {
          ...stream,
          [event.type]: stream[event.type] + event.content,
        };

        if (Date.now() - drawnAt >= DRAW_INTERVAL) draw();
      }
    }
  };

  // ==========================================
  // GENERATE
  // ==========================================

  // job: see lib/llama/answers.js.
  const generate = async (source, job, history, reader) => {
    const { chatId } = source;

    setNotice(chatId, null);

    setStream(chatId, {
      replaceFrom: job.type === "answer" ? undefined : job.messageId,
      edited:
        job.type === "edit"
          ? { content: job.content, files: job.files }
          : undefined,
      reasoning: "",
      content: "",
      web: [],
      commands: [],
      isPicture: readPictureRequest(history.at(-1)?.content) !== null,
    });

    let notice;
    let isStarted = false;

    try {
      const response = await fetch(ANSWER_API, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ...buildRequest(source, history),
          chatId,
          job,
        }),
        signal: reader.controller.signal,
      });

      isStarted = response.ok;
      ({ notice } = await follow(chatId, response, reader));
    } catch (error) {
      if (reader.controller.signal.aborted) return;

      logError("generate:", error);

      notice = isStarted
        ? {
            text: `${error.message} Reload the page to see whether the answer was saved.`,
            canRetry: false,
          }
        : {
            text: `The answer could not be completed. ${error.message}`,
            canRetry: true,
          };
    }

    if (notice) {
      setNotice(chatId, {
        text: notice.text,
        // After an edit is saved, only its answer is missing.
        job: notice.isEditSaved ? { type: "answer" } : job,
        canRetry: notice.canRetry,
      });
    }
  };

  // Runs one piece of work for a chat, unless it already has some.
  const exclusively = async (chatId, work) => {
    if (readers.current.has(chatId)) return false;

    const reader = {
      isStopped: false,
      controller: new AbortController(),
    };

    readers.current.set(chatId, reader);
    setStream(chatId, null);

    try {
      return await work(reader);
    } finally {
      if (readers.current.get(chatId) === reader) {
        readers.current.delete(chatId);

        setStreams(({ [chatId]: done, ...others }) => others);
        setStops(({ [chatId]: done, ...others }) => others);
      }
    }
  };

  // Shows an answer that was already being generated.
  const resume = (chatId) =>
    exclusively(chatId, async (reader) => {
      const { signal } = reader.controller;

      try {
        const response = await fetch(answerOf(chatId), { signal });

        // 404: it was finished meanwhile.
        if (response.status !== 404) {
          const { notice } = await follow(chatId, response, reader);

          if (notice) {
            setNotice(chatId, {
              text: notice.text,
              canRetry: false,
            });
          }
        }

        // The chat may have been loaded before the answer was saved.
        await refreshChat(chatId);
      } catch (error) {
        if (!signal.aborted) logError("resume:", error);
      }
    });

  // After a reload.
  useEffect(() => {
    const running = readers.current;
    let isCurrent = true;

    fetch(ANSWER_API)
      .then((response) => response.json())
      .then(({ chatIds = [] }) => {
        if (isCurrent) chatIds.forEach(resume);
      })
      // Loading the chats shows what is wrong.
      .catch(() => {});

    return () => {
      isCurrent = false;
      running.forEach(({ controller }) => controller.abort());
    };
  }, []);

  // ==========================================
  // ACTIONS
  // ==========================================

  const canAsk = ({ chatId, engine }) => {
    if (chatId && engine?.key) return true;

    console.error("No chat or engine");

    return false;
  };

  /*
   * Resolves as soon as the message is saved: true, or false when
   * it was not, so that the message box can give everything back.
   */
  const sendMessage = (source, { text, files }) =>
    new Promise((resolve) => {
      const content = text.trim();

      if (!content && !files.length) {
        resolve(false);
        return;
      }

      if (!canAsk(source)) {
        resolve(false);
        return;
      }

      exclusively(source.chatId, async (reader) => {
        const { chatId, messages } = source;
        let saved;

        setNotice(chatId, null);

        try {
          saved = await saveMessage({
            chatId,
            content,
            files,
          });
        } catch (error) {
          logError("sendMessage:", error);

          setNotice(chatId, {
            text: `Your message was not sent. ${error.message}`,
            canRetry: false,
          });

          return;
        }

        resolve(true);

        await generate(
          source,
          { type: "answer" },
          [...messages, saved.message],
          reader
        );
      }).finally(() => resolve(false));
    });

  const run = (source, job) =>
    canAsk(source) &&
    exclusively(source.chatId, (reader) => {
      const { messages } = source;

      const index =
        job.type === "answer"
          ? messages.length
          : messages.findIndex(
              (message) => message._id === job.messageId
            );

      if (index === -1) return false;

      const history = messages.slice(0, index);

      if (job.type === "edit") {
        history.push({
          role: "user",
          content: job.content,
          files: job.files,
        });
      }

      return generate(source, job, history, reader);
    });

  /*
   * /compact: from now on the model reads a summary instead of the
   * messages so far. focus: what the person wants to keep.
   */
  const compact = (source, focus = "") =>
    canAsk(source) &&
    exclusively(source.chatId, async (reader) => {
      const { chatId, messages, engine } = source;
      const { signal } = reader.controller;

      setNotice(chatId, null);
      setStream(chatId, { isCompacting: true });

      try {
        const response = await fetch(ANSWER_API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chatId,
            model: engine.key,
            max_context: contextOf(source).maxContext,
            job: {
              type: "compact",
              messageId: messages.at(-1)._id,
              focus,
            },
            messages: messages.map(({ role, content, files, commands, summary }) => ({
              role,
              content,
              commands,
              // A summary only names the images.
              files: files?.map(({ kind, name, text }) => ({
                kind,
                name,
                text,
              })),
              summary: summary && { content: summary.content },
            })),
          }),
          signal,
        });

        const { notice } = await follow(chatId, response, reader);

        if (notice) setNotice(chatId, notice);

        await refreshChat(chatId);
      } catch (error) {
        if (signal.aborted) return;

        logError("compact:", error);
        setNotice(chatId, {
          text: `This chat could not be compacted. ${error.message}`,
          canRetry: false,
        });
      }
    });

  // The model reads the messages themselves again.
  const undoCompact = async (chatId, messageId) => {
    try {
      const response = await fetch(
        `/api/chats/${chatId}/summary?messageId=${messageId}`,
        { method: "DELETE" },
      );

      if (!response.ok) throw new Error((await response.json()).message);

      await refreshChat(chatId);
    } catch (error) {
      logError("undoCompact:", error);
      setNotice(chatId, {
        text: `The summary was not undone. ${error.message}`,
        canRetry: false,
      });
    }
  };

  const retry = (source) =>
    run(
      source,
      notices[source.chatId]?.job || { type: "answer" }
    );

  const regenerate = (source, messageId) =>
    run(source, { type: "regenerate", messageId });

  const editMessage = (source, messageId, { text, files }) =>
    run(source, {
      type: "edit",
      messageId,
      content: text.trim(),
      files,
    });

  // Throws when it was not decided. The stream shows what happens then.
  // always: "answer" or "chat", to approve the next ones there too.
  const decideCommand = (chatId, id, approve, always) =>
    sendJson(
      "/api/commands/decide",
      "POST",
      { chatId, id, approve, always },
      "Your decision was not sent"
    );

  // What there is of the answer is saved.
  const stop = (chatId) => {
    const reader = readers.current.get(chatId);

    if (!reader) return;

    reader.isStopped = true;
    setStop(chatId, {});
    requestStop(chatId);
  };

  const dismissNotice = (chatId) => setNotice(chatId, null);

  return {
    streams,
    notices,
    stops,
    sendMessage,
    editMessage,
    regenerate,
    decideCommand,
    compact,
    undoCompact,
    retry,
    stop,
    dismissNotice,
  };
}
