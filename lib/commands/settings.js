import { dbConnect } from "../../config/db.js";
import AppSettings from "../../models/AppSettings.js";
import { isInDocker } from "../docker.js";

import { DEFAULT_IMAGE } from "./docker.js";
import { readFolder } from "./folder.js";

// Such as node:24-bookworm-slim, or ghcr.io/someone/tools:1.
export const isImageName = (text) =>
  /^[a-z0-9][a-zA-Z0-9._/:@-]{0,254}$/.test(text);

// The container of the app has no Docker, and not the folders of the computer.
export const IN_DOCKER_PROBLEM =
  "Commands don't work while the app itself runs in Docker. Start it with npm to use them.";

/*
 * Server only. What commands use now: { folder, image }, or { problem }
 * when an admin has not turned them on.
 */
export async function loadCommandSettings() {
  if (isInDocker()) return { problem: IN_DOCKER_PROBLEM };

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
