import { dbConnect } from "../../config/db.js";
import AppSettings from "../../models/AppSettings.js";

import { DEFAULT_IMAGE } from "./docker.js";
import { readFolder } from "./folder.js";

// Such as node:24-bookworm-slim, or ghcr.io/someone/tools:1.
export const isImageName = (text) =>
  /^[a-z0-9][a-zA-Z0-9._/:@-]{0,254}$/.test(text);

/*
 * Server only. What commands use now: { folder, image }, or { problem }
 * when an admin has not turned them on.
 */
export async function loadCommandSettings() {
  await dbConnect();

  const { commands } = (await AppSettings.findById("app").lean()) || {};

  if (!commands?.enabled) {
    return { problem: "Commands are turned off in the settings." };
  }

  const { folder, problem } = await readFolder(commands.folder);

  return problem
    ? { problem }
    : { folder, image: commands.image || DEFAULT_IMAGE };
}
