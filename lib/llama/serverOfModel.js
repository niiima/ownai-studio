import { dbConnect } from "../../config/db.js";
import AppSettings from "../../models/AppSettings.js";
import LlamaModel from "../../models/LlamaModel.js";

import { fromHere } from "../docker.js";

/*
 * Server only. Addresses come from the database or .env, never from a
 * chat request, so that request cannot choose where the app connects.
 */

// The server from the settings, or else from .env, as the person wrote it.
export async function savedServer() {
  await dbConnect();

  const settings = await AppSettings.findById("app").lean();

  return settings?.llamaUrl || process.env.LLAMA_CPP_URL;
}

// The address to connect to for a model.
export async function serverOfModel(key) {
  try {
    await dbConnect();

    const model = await LlamaModel.findOne({ key: String(key) }).lean();

    return fromHere(model?.url || (await savedServer()));
  } catch (error) {
    // The models in model/model.js work without the database.
    console.warn("serverOfModel:", error.message);

    return fromHere(process.env.LLAMA_CPP_URL);
  }
}
