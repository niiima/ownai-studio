import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";

const MAX_FOLDERS = 50;
const MAX_PACKAGE_SIZE = 256 * 1024;

// Not a link: that could lead out of the folder.
export async function sizeOfFile(...parts) {
  try {
    const info = await lstat(path.join(...parts));

    return info.isFile() ? info.size : null;
  } catch {
    return null;
  }
}

export async function isFolder(...parts) {
  try {
    return (await lstat(path.join(...parts))).isDirectory();
  } catch {
    return false;
  }
}

// The package.json of a project, or null.
export async function readPackage(folder) {
  const size = await sizeOfFile(folder, "package.json");

  if (size === null || size > MAX_PACKAGE_SIZE) return null;

  try {
    const found = JSON.parse(
      await readFile(path.join(folder, "package.json"), "utf8"),
    );

    return found && typeof found === "object" ? found : null;
  } catch {
    return null;
  }
}

// Where a project can be: the folder itself, as "", and those right inside it.
export async function projectFolders(folder) {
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

  return ["", ...names];
}
