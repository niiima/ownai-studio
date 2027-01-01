import { dbConnect } from "../../config/db.js";
import AppSettings from "../../models/AppSettings.js";

import { fromHere } from "../docker.js";
import { savedServer, serverOfModel } from "../llama/serverOfModel.js";

import {
  canMakePictures,
  NO_PICTURES,
  readImageServer,
  readPictureModels,
} from "./pictures.js";

// The reply of /v1/models, or null.
async function askModels(url) {
  try {
    const response = await fetch(`${url}/v1/models`, {
      signal: AbortSignal.timeout(3000),
    });

    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

async function savedPictures() {
  try {
    await dbConnect();

    return (await AppSettings.findById("app").lean())?.pictures;
  } catch (error) {
    // As in serverOfModel: the model server works without the database.
    console.warn("pictureServer:", error.message);

    return null;
  }
}

/*
 * Server only. Where pictures are made for a chat with this model:
 * { url, models, isPlain }, see readImageServer.
 *
 * The image server from the settings comes first. It is also returned
 * when it gives no list: it may be busy drawing, and when it is off, the
 * person has to read that. Without one, it is the chat model's own
 * server, and then the default one, if they tell that they have image
 * models.
 */
export async function pictureServer(modelKey) {
  const pictures = await savedPictures();

  if (pictures?.url) {
    const url = fromHere(pictures.url);

    return { url, ...readImageServer(await askModels(url), pictures) };
  }

  const own = await serverOfModel(modelKey);
  const saved = fromHere(await savedServer().catch(() => null));

  for (const url of new Set([own, saved])) {
    const models = url ? readPictureModels(await askModels(url)) : NO_PICTURES;

    if (canMakePictures(models)) return { url, models, isPlain: false };
  }

  return { url: own, models: NO_PICTURES, isPlain: false };
}

/*
 * What the server at this address says of itself: { ids }, its models.
 * Throws with a message for the admin.
 */
export async function checkImageServer(url) {
  let response;

  try {
    response = await fetch(`${fromHere(url)}/v1/models`, {
      signal: AbortSignal.timeout(5000),
    });
  } catch (cause) {
    throw new Error(
      `No image server answered at ${url}. Check that it is running, and that the address is right.`,
      { cause },
    );
  }

  const reply = await response.json().catch(() => null);

  if (reply?.code === "model_not_loaded") {
    throw new Error(
      `The image server at ${url} runs, but has no model loaded. Start it with an image model.`,
    );
  }

  if (!response.ok || !Array.isArray(reply?.data)) {
    throw new Error(
      `Something answers at ${url}, but not as an image server with the OpenAI API. ComfyUI, for example, needs another program in between.`,
    );
  }

  return reply;
}
