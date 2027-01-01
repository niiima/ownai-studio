import path from "node:path";

import {
  isFolder,
  projectFolders,
  readPackage,
  sizeOfFile,
} from "./projectFiles.js";

const SERVER_FILES = ["app", "server", "index", "main"].flatMap((name) =>
  ["js", "mjs", "cjs"].map((ending) => `${name}.${ending}`),
);

/*
 * The script that shows a project, or null. "start" is for using it.
 * Tools such as Vite only have the other two: "preview" shows what was
 * built, and "dev" needs no build.
 */
async function findScript(folder) {
  const scripts = (await readPackage(folder))?.scripts;
  const has = (name) => typeof scripts?.[name] === "string";

  if (has("start")) return "npm start";
  if (!(await isFolder(folder, "node_modules"))) return null;
  if (has("preview") && (await isFolder(folder, "dist"))) return "npm run preview";

  return has("dev") ? "npm run dev" : null;
}

async function needsPackages(folder) {
  const dev = (await readPackage(folder))?.scripts?.dev;

  return typeof dev === "string" && !(await isFolder(folder, "node_modules"));
}

async function readTarget(folder, dir) {
  const full = path.join(folder, dir);

  const script = await findScript(full);

  if (script) return { dir, command: script };

  for (const file of SERVER_FILES) {
    if ((await sizeOfFile(full, file)) !== null) {
      // With a page beside it, main.js is a script of that page.
      const isScript =
        !file.startsWith("app.") &&
        !file.startsWith("server.") &&
        (await sizeOfFile(full, "index.html")) !== null;

      if (!isScript) return { dir, command: `node ${file}` };
    }
  }

  // The page of an app that needs its packages first would stay empty.
  if (await needsPackages(full)) return null;

  // command: null is a folder of pages, without a server of its own.
  return (await sizeOfFile(full, "index.html")) === null
    ? null
    : { dir, command: null };
}

/*
 * Server only. What can be previewed in the folder for commands: itself,
 * and the folders right inside it. Each is { dir, command }, where dir is
 * "" or a name.
 */
export async function previewTargets(folder) {
  const targets = await Promise.all(
    (await projectFolders(folder)).map((dir) => readTarget(folder, dir)),
  );

  return targets.filter(Boolean);
}
