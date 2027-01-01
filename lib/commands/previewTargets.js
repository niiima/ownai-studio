import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";

const SERVER_FILES = ["app", "server", "index", "main"].flatMap((name) =>
  ["js", "mjs", "cjs"].map((ending) => `${name}.${ending}`),
);

const MAX_FOLDERS = 50;
const MAX_PACKAGE_SIZE = 256 * 1024;

// Not a link: that could lead out of the folder.
async function sizeOfFile(...parts) {
  try {
    const info = await lstat(path.join(...parts));

    return info.isFile() ? info.size : null;
  } catch {
    return null;
  }
}

async function hasStartScript(folder) {
  const size = await sizeOfFile(folder, "package.json");

  if (size === null || size > MAX_PACKAGE_SIZE) return false;

  try {
    const text = await readFile(path.join(folder, "package.json"), "utf8");

    return typeof JSON.parse(text)?.scripts?.start === "string";
  } catch {
    return false;
  }
}

async function readTarget(folder, dir) {
  const full = path.join(folder, dir);

  if (await hasStartScript(full)) return { dir, command: "npm start" };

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
  const entries = await readdir(folder, { withFileTypes: true });

  const names = entries
    .filter(
      (entry) =>
        entry.isDirectory() &&
        !entry.name.startsWith(".") &&
        entry.name !== "node_modules",
    )
    .map(({ name }) => name)
    .sort()
    .slice(0, MAX_FOLDERS);

  const targets = await Promise.all(
    ["", ...names].map((dir) => readTarget(folder, dir)),
  );

  return targets.filter(Boolean);
}
