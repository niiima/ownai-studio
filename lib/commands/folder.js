import { realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

// Whether inner is outer, or a folder somewhere in it.
function isInside(inner, outer) {
  const way = path.relative(outer, inner);

  return !way || (way.split(path.sep)[0] !== ".." && !path.isAbsolute(way));
}

const realOrNull = (folder) => realpath(folder).catch(() => null);

const SYSTEM_FOLDERS =
  process.platform === "win32"
    ? [
        process.env.SystemRoot,
        process.env.ProgramFiles,
        process.env["ProgramFiles(x86)"],
        process.env.ProgramData,
        process.env.APPDATA,
        process.env.LOCALAPPDATA,
      ].filter(Boolean)
    : ["/etc", "/usr", "/bin", "/sbin", "/lib", "/boot", "/dev", "/proc", "/sys", "/run", "/var", "/System", "/Library"];

/*
 * Server only. Checks the folder that commands may use. Returns
 * { folder }, which is its real path, or { problem }.
 *
 * Commands can change everything in it. So it cannot be a folder that
 * holds this app, with its .env, or the person's whole home folder.
 */
export async function readFolder(
  text,
  { app = process.cwd(), home = homedir(), system = SYSTEM_FOLDERS } = {},
) {
  const typed = String(text ?? "").trim().replace(/^"(.*)"$/, "$1");

  if (!typed) return { problem: "Choose a folder first." };
  if (!path.isAbsolute(typed)) return { problem: "Write the whole path of the folder." };

  const folder = await realOrNull(typed);

  if (!folder || !(await stat(folder)).isDirectory()) {
    return { problem: "This folder does not exist." };
  }

  // Docker reads a comma or a quote as the end of the path.
  if (/[,"\r\n]/.test(folder)) {
    return { problem: "The path can't have a comma or a quote in it." };
  }

  if (path.dirname(folder) === folder || /^\\\\/.test(folder)) {
    return { problem: "Choose a folder, not a whole drive or a network share." };
  }

  const isAround = async (place) => {
    const real = await realOrNull(place);

    return real && isInside(real, folder);
  };

  if (await isAround(home)) {
    return { problem: "This folder holds all your files. Choose a smaller one." };
  }

  const appFolder = (await realOrNull(app)) || app;

  if (isInside(appFolder, folder) || isInside(folder, appFolder)) {
    return { problem: "Commands can't use the folder of this app. Choose another one." };
  }

  for (const place of system) {
    const real = await realOrNull(place);

    if (real && (isInside(folder, real) || isInside(real, folder))) {
      return { problem: "This folder belongs to the system. Choose another one." };
    }
  }

  return { folder };
}
