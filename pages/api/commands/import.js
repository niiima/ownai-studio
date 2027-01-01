import { withUser } from "../../../lib/auth/withUser.js";
import { takeFolder } from "../../../lib/commands/folderLock.js";
import {
  ImportProblem,
  importRepository,
  importZip,
  readAll,
  TOO_LARGE,
} from "../../../lib/commands/importProject.js";
import { loadCommandSettings } from "../../../lib/commands/settings.js";

export const config = {
  // The body can be a ZIP.
  api: { bodyParser: false },
};

const MAX_LINK_SIZE = 4096;

async function readLink(req) {
  try {
    const body = await readAll(req, MAX_LINK_SIZE);

    return JSON.parse(await body.text()).link;
  } catch {
    return "";
  }
}

/*
 * Puts a project into a new folder inside the folder for commands. Nothing
 * of it runs here. Only for admins.
 *
 * POST, with a ZIP as the body and ?name= for the folder, or with { link }
 * as JSON. Answers { dir, count, skipped }, see importProject.js.
 */
async function handler(req, res) {
  const refuse = (status, message) =>
    res.status(status).json({ success: false, message });

  if (req.method !== "POST") return refuse(405, "Method not allowed");

  let lock;

  try {
    const { folder, problem } = await loadCommandSettings();

    if (problem) return refuse(409, problem);

    const isLink = /^application\/json\b/.test(req.headers["content-type"]);
    const link = isLink && (await readLink(req));
    const zip = !isLink && (await readAll(req));

    if (!isLink && !zip) return refuse(413, TOO_LARGE);

    lock = await takeFolder("import");

    if (lock.problem) return refuse(409, lock.problem);

    // The page was closed.
    const stopped = new AbortController();

    res.on("close", () => stopped.abort());

    const { signal } = stopped;

    const result = isLink
      ? await importRepository({ folder, link, signal })
      : await importZip({
          folder,
          zip,
          name: String(req.query.name ?? "").replace(/\.zip$/i, ""),
          signal,
        });

    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    if (error instanceof ImportProblem) return refuse(422, error.message);
    if (res.closed) return;

    console.error("/api/commands/import:", error);

    return refuse(500, "The project could not be added.");
  } finally {
    lock?.release?.();
  }
}

export default withUser(handler, { adminOnly: true });
