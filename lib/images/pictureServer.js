import { fromHere } from "../docker.js";
import { savedServer, serverOfModel } from "../llama/serverOfModel.js";

import { canMakePictures, NO_PICTURES, readPictureModels } from "./pictures.js";

async function askModels(url) {
  try {
    const response = await fetch(`${url}/v1/models`, {
      signal: AbortSignal.timeout(3000),
    });

    return readPictureModels(await response.json());
  } catch {
    return NO_PICTURES;
  }
}

/*
 * Server only. Where pictures are made for a chat with this model:
 * { url, models }, see readPictureModels. First its own server, then the
 * one from the settings.
 */
export async function pictureServer(modelKey) {
  const own = await serverOfModel(modelKey);
  const models = await askModels(own);

  if (canMakePictures(models)) return { url: own, models };

  const saved = fromHere(await savedServer().catch(() => null));

  return saved && saved !== own
    ? { url: saved, models: await askModels(saved) }
    : { url: own, models };
}
