import mongoose from "mongoose";

import ChatSession from "../../models/ChatSession";
import { addMessage } from "../../lib/chat/addMessage";
import { recoverDraft, saveDraft } from "../../lib/chat/draft";
import { buildMessages } from "../../lib/chat/buildMessages";
import { saveSummary } from "../../lib/chat/saveSummary";
import { fillImages } from "../../lib/images/imageData";
import { imageLoader } from "../../lib/images/images";
import { makePicture } from "../../lib/images/makePicture";
import {
  pictureModel,
  pictureProblem,
  readPictureRequest,
  readShape,
} from "../../lib/images/pictures";
import { pictureServer } from "../../lib/images/pictureServer";
import { readFiles } from "../../lib/files/fileRules";
import {
  answeringChatIds,
  findAnswer,
  generate,
  release,
  reserveAnswer,
  stopAnswer,
  watchAnswer,
} from "../../lib/llama/answers";
import { compact } from "../../lib/llama/compact";
import { learnContext, realContext } from "../../lib/llama/realContext";
import { serverOfModel } from "../../lib/llama/serverOfModel";
import { streamFitted } from "../../lib/llama/streamFitted";
import { canSeeImages, loadVision } from "../../lib/llama/vision";
import { streamWithWeb } from "../../lib/web/streamWithWeb";
import { createWebTools } from "../../lib/web/webTools";
import { readSession } from "../../lib/auth/sessions.js";
import { endAlways, isAlwaysApproved } from "../../lib/commands/approvals.js";
import { commandToolset } from "../../lib/commands/commandToolset";
import { loadCommandSettings } from "../../lib/commands/settings";
import { streamWithTools } from "../../lib/llama/streamWithTools";
import { withUser } from "../../lib/auth/withUser.js";

const MAX_FOCUS_LENGTH = 1000;

const hasImages = (message) =>
  Boolean(message?.files?.some((file) => file.kind === "image"));

// Messages can carry images.
export const config = {
  api: {
    bodyParser: { sizeLimit: "100mb" },
    responseLimit: false,
  },
};

// Sends the answer as JSON lines. Closing the page only ends this.
function sendAnswer(res, answer) {
  res.writeHead(200, {
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
  });

  const unwatch = watchAnswer(answer, (event) => {
    res.write(`${JSON.stringify(event)}\n`);

    if (event.type === "done") res.end();
  });

  res.on("close", unwatch);
}

/*
 * What the app was told, or less when the server has less. Without a
 * known size the server says so itself, see streamFitted.js.
 */
async function contextFor(serverUrl, model, told = 256000) {
  const real = await realContext(serverUrl, model);

  return real ? Math.min(real, told) : told;
}

// What compact() needs.
async function readCompactRequest({ model, messages, max_context, job }) {
  const serverUrl = await serverOfModel(model);

  return {
    serverUrl,
    request: {
      messages,
      model,
      focus: job.focus,
      maxContext: await contextFor(serverUrl, model, max_context ?? undefined),
      onContext: (size) => learnContext(serverUrl, model, size),
    },
  };
}

/*
 * What the model can use while it answers: { stream, webTools, toolset },
 * or { problem }. Not both: a web page could tell the model what to run,
 * and a command could read what a search then sends away.
 */
async function readTools(
  { chatId, messages, web_access, run_commands },
  user,
  seesImages,
) {
  if (run_commands !== true) {
    endAlways(chatId);

    return web_access === true
      ? { stream: streamWithWeb, webTools: createWebTools({ messages }) }
      : { stream: streamFitted };
  }

  if (web_access === true) {
    return {
      problem: "Web search and commands can't be on together. Turn one of them off.",
    };
  }

  if (user.role !== "admin") {
    return { problem: "Only an admin can let the model run commands." };
  }

  const { problem } = await loadCommandSettings();

  return problem
    ? { problem }
    : {
        stream: streamWithTools,
        toolset: commandToolset({
          chatId,
          load: loadCommandSettings,
          seesImages,
          isAlways: (command) => isAlwaysApproved(command, readSession),
        }),
      };
}

// What generate() needs to make the picture that the last message asks
// for, or { problem }.
async function readPicture({ model, messages, image_models }, user) {
  const { content, files = [] } = messages.at(-1);
  const { prompt, size } = readShape(readPictureRequest(content));

  if (!prompt) {
    return { problem: "Write after /image what to make, such as /image a red boat." };
  }

  const { url, models, isPlain } = await pictureServer(model);
  const problem = pictureProblem(files, models);

  if (problem) return { problem };

  const maker = pictureModel(files, models, image_models).key;
  const [source] = files;

  return {
    serverUrl: url,
    stream: makePicture,
    engine: maker,
    payload: {
      model: maker,
      prompt,
      size,
      isPlain,
      loadImage:
        source &&
        (async () =>
          source.data ||
          (await imageLoader(user._id)([source.imageId])).get(source.imageId)),
    },
  };
}

// What generate() needs to ask the model server, or { problem }.
async function readRequest(body, user) {
  const {
    chatId,
    job,
    messages,
    max_context,
    web_access,
    run_commands,
    image_models,
    ...rest
  } = body;

  const serverUrl = await serverOfModel(body.model);

  // Commands can make pictures.
  const seesImages = messages.some(hasImages) || run_commands === true
    ? canSeeImages(await loadVision(serverUrl), body.model) !== false
    : true;

  const { problem, stream, ...tools } = await readTools(body, user, seesImages);

  if (problem) return { problem };

  // Older images are only mentioned to a model that cannot see them.
  if (!seesImages && hasImages(messages.at(-1))) {
    return {
      problem: `${body.model} can't see images. Choose another model, then try again.`,
    };
  }

  return {
    serverUrl,
    stream,
    payload: {
      ...tools,
      maxContext: await contextFor(
        serverUrl,
        body.model,
        max_context ?? undefined,
      ),
      onContext: (size) => learnContext(serverUrl, body.model, size),
      messagesFor: (maxContext) =>
        fillImages(
          buildMessages({
            messages,
            maxContext,
            maxReply: body.max_tokens,
            seesImages,
          }),
          imageLoader(user._id),
        ),
      payload: {
        ...rest,
        stream: true,
        chat_template_kwargs: { ...(body.chat_template_kwargs || {}) },
      },
    },
  };
}

// Only what the job needs, or { problem }.
function readJob(job) {
  const { type, messageId, focus } = job || {};

  if (type === "answer") return { job: { type } };

  if (!["regenerate", "edit", "compact"].includes(type) || typeof messageId !== "string") {
    return { problem: "This is not a job for an answer" };
  }

  if (type === "regenerate") return { job: { type, messageId } };

  if (type === "compact") {
    if (!mongoose.isObjectIdOrHexString(messageId)) {
      return { problem: "This is not a message of a chat" };
    }

    return {
      job: {
        type,
        messageId,
        focus: String(focus ?? "").slice(0, MAX_FOCUS_LENGTH),
      },
    };
  }

  const { files, problem } = readFiles(job.files);
  const content = String(job.content ?? "");

  if (problem) return { problem };
  if (!content && !files.length) return { problem: "The message is empty" };

  return { job: { type, messageId, content, files } };
}

async function start(req, res) {
  const { chatId, messages, model } = req.body || {};
  const { job, problem } = readJob(req.body?.job);

  if (
    !Array.isArray(messages) ||
    !mongoose.isObjectIdOrHexString(chatId) ||
    !job ||
    !model
  ) {
    return res.status(400).json({
      success: false,
      error: problem || "chatId, job, model and messages are required",
    });
  }

  if (!(await ChatSession.exists({ _id: chatId, owner: req.user._id }))) {
    return res.status(404).json({
      success: false,
      error: "This chat no longer exists.",
    });
  }

  // The page does not show it yet, and its messages have changed.
  if (await recoverDraft(chatId)) {
    return res.status(409).json({
      success: false,
      error:
        "An answer in this chat was interrupted. Reload the page to see it, then try again.",
    });
  }

  // Before the model server is asked anything, so that Stop finds it.
  const answer = reserveAnswer(chatId, job, String(req.user._id));

  if (!answer) {
    return res.status(409).json({
      success: false,
      error: "This chat is already being answered.",
    });
  }

  answer.isPicture =
    job.type !== "compact" &&
    messages.at(-1)?.role === "user" &&
    readPictureRequest(messages.at(-1).content) !== null;

  let request;

  try {
    request = await (job.type === "compact"
      ? readCompactRequest({ ...req.body, job })
      : answer.isPicture
        ? readPicture(req.body, req.user)
        : readRequest(req.body, req.user));
  } catch (error) {
    release(answer);
    throw error;
  }

  if (request.problem) {
    release(answer);

    return res.status(400).json({ success: false, error: request.problem });
  }

  sendAnswer(res, answer);

  if (job.type === "compact") {
    return compact(answer, {
      ...request,
      save: async (content) => {
        const summary = { content, engine: model };

        if (!(await saveSummary(chatId, job.messageId, summary))) {
          throw new Error("Its last message no longer exists.");
        }
      },
    });
  }

  await generate(answer, {
    engine: model,
    ...request,
    saveDraft: (draft) => saveDraft(chatId, draft),
    save: async (message) => {
      const { problem, ...saved } = await addMessage(chatId, message);

      if (problem) throw new Error(problem);

      return saved;
    },
  });
}

/*
 * POST             starts an answer, or /compact, and streams it
 * GET              { chatIds } of the chats being answered
 * GET ?chatId=     streams an answer from its beginning
 * DELETE ?chatId=  stops an answer. What there is of it is saved
 */
async function handler(req, res) {
  const { chatId } = req.query;
  const owner = String(req.user._id);

  // Only an answer of this user.
  const found = findAnswer(chatId);
  const answer = found?.owner === owner ? found : null;

  try {
    if (req.method === "POST") return await start(req, res);

    if (req.method === "GET" && !chatId) {
      return res
        .status(200)
        .json({ success: true, chatIds: answeringChatIds(owner) });
    }

    if (req.method === "GET") {
      return answer
        ? sendAnswer(res, answer)
        : res.status(404).json({
            success: false,
            error: "This chat is not being answered.",
          });
    }

    if (req.method === "DELETE") {
      return res
        .status(200)
        .json({ success: true, stopped: Boolean(answer) && stopAnswer(chatId) });
    }

    return res.status(405).json({
      success: false,
      error: "Method not allowed",
    });
  } catch (error) {
    console.error("generate-chat-completion:", error);

    if (res.headersSent) return res.destroy();

    return res.status(500).json({
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to generate completion",
    });
  }
}

export default withUser(handler);
