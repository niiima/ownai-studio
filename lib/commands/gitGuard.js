import { watch } from "node:fs";
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

/*
 * Server only. Git on this computer runs what .git says to: its hooks, and
 * programs that its config names. Commands can write to the folder, so they
 * could leave something there that runs outside the container.
 *
 * Two things keep them from it. Each .git that is there is mounted
 * read-only. That is not enough on Windows and macOS, where the same folder
 * also answers to .GIT and git~1, and it does not stop a new .git. So what
 * git runs is also compared with what it was before, and put back.
 */

// How far into the folder projects with a .git are looked for.
const MAX_DEPTH = 8;

// Of a git folder, what can make git run something.
const FILES = ["config", "config.worktree", "commondir"];

const isGit = (name) => name.toLowerCase() === ".git";

// A write that a running command makes to any of these is looked at at once.
const GIT_PATH = /(^|[\\/])(\.git|git~\d+)([\\/]|$)/i;

const entriesOf = (folder) =>
  readdir(folder, { withFileTypes: true }).catch(() => []);

const infoOf = (file) => lstat(file, { bigint: true }).catch(() => null);

// Every .git in the folder, as paths inside it with "/".
async function findGits(folder, inside = "", depth = 0) {
  const found = [];

  for (const entry of await entriesOf(path.join(folder, inside))) {
    const here = inside ? `${inside}/${entry.name}` : entry.name;

    if (isGit(entry.name)) found.push(here);
    else if (
      entry.isDirectory() &&
      depth < MAX_DEPTH &&
      entry.name !== "node_modules"
    ) {
      found.push(...(await findGits(folder, here, depth + 1)));
    }
  }

  return found;
}

// What is at a path, without following a link: a file, a link or a folder.
async function readItem(file) {
  const info = await infoOf(file);

  if (!info) return null;

  if (info.isSymbolicLink()) {
    return { type: "link", target: await readlink(file) };
  }

  if (info.isDirectory()) return { type: "folder" };

  return info.isFile()
    ? { type: "file", data: await readFile(file), mode: Number(info.mode) }
    : { type: "other" };
}

/*
 * What git can run from a git folder, by path inside it. Also of the git
 * folders of its submodules and worktrees.
 */
async function readControls(gitDir, inside = "", found = new Map()) {
  const add = async (name) => {
    const item = await readItem(path.join(gitDir, name));

    if (item) found.set(name, item);

    return item;
  };

  const at = (name) => (inside ? `${inside}/${name}` : name);

  for (const name of FILES) await add(at(name));

  const addTree = async (name) => {
    if ((await add(name))?.type !== "folder") return;

    for (const entry of await entriesOf(path.join(gitDir, name))) {
      await addTree(`${name}/${entry.name}`);
    }
  };

  await addTree(at("hooks"));

  for (const entry of await entriesOf(path.join(gitDir, at("worktrees")))) {
    for (const name of FILES) await add(at(`worktrees/${entry.name}/${name}`));
  }

  // A submodule's name can have folders of its own.
  const addModules = async (name) => {
    for (const entry of await entriesOf(path.join(gitDir, name))) {
      if (!entry.isDirectory()) continue;

      const here = `${name}/${entry.name}`;

      if (await infoOf(path.join(gitDir, here, "HEAD"))) {
        await readControls(gitDir, here, found);
      } else {
        await addModules(here);
      }
    }
  };

  await addModules(at("modules"));

  return found;
}

// One .git: a folder, or a file or link that points to one.
async function readGit(folder, inside) {
  const file = path.join(folder, inside);
  const info = await infoOf(file);
  const item = await readItem(file);

  return (
    item && {
      id: `${info.dev}:${info.ino}`,
      item,
      controls: item.type === "folder" ? await readControls(file) : new Map(),
    }
  );
}

const isSame = (a, b) =>
  a?.type === b?.type &&
  (a?.type !== "file" ||
    (a.data.equals(b.data) && (a.mode & 0o111) === (b.mode & 0o111))) &&
  (a?.type !== "link" || a.target === b.target);

/*
 * Puts one item back. What is there now is removed first, and a link is
 * removed and not followed.
 */
async function putBack(file, item) {
  await rm(file, { recursive: true, force: true, maxRetries: 3 });

  if (!item) return;

  await mkdir(path.dirname(file), { recursive: true });

  if (item.type === "folder") await mkdir(file);
  if (item.type === "link") await symlink(item.target, file);

  if (item.type === "file") {
    await writeFile(file, item.data, { flag: "wx", mode: item.mode });
  }
}

// A new .git gets a name that git does not read.
async function setAside(file) {
  for (let count = 1; count < 100; count += 1) {
    const target = `${file}-set-aside${count === 1 ? "" : `-${count}`}`;

    if (await infoOf(target)) continue;

    try {
      await rename(file, target);

      return path.basename(target);
    } catch {
      break;
    }
  }

  // It cannot be renamed, so what git would run is taken out of it.
  await rm(file, { recursive: true, force: true, maxRetries: 3 });

  return null;
}

// What is in the folder now: Map of { id, item, controls } by path.
export async function readGits(folder) {
  const found = new Map();

  for (const inside of await findGits(folder)) {
    const git = await readGit(folder, inside);

    if (git) found.set(inside, git);
  }

  return found;
}

/*
 * Undoes what changed since before, see readGits. Returns a line for each
 * thing that was undone.
 */
export async function restoreGits(folder, before) {
  const undone = [];
  const byId = new Map([...before.values()].map((git) => [git.id, git]));

  const attempt = async (name, work) => {
    try {
      undone.push(await work());
    } catch (error) {
      console.warn("git:", error.message);
      undone.push(`${name} was changed and could not be put back. Check it before you use git.`);
    }
  };

  for (const inside of await findGits(folder)) {
    const now = await readGit(folder, inside);

    if (!now) continue;

    // A project can be moved or renamed: its .git is still the same one.
    const was = byId.get(now.id) ?? before.get(inside);
    const file = path.join(folder, inside);

    if (!was) {
      await attempt(inside, async () => {
        const name = await setAside(file);

        return name
          ? `A new ${inside} was renamed to ${name}.`
          : `A new ${inside} was removed.`;
      });
    } else if (was.item.type !== "folder" || now.item.type !== "folder") {
      if (!isSame(was.item, now.item)) {
        await attempt(inside, async () => {
          await putBack(file, was.item);

          return `${inside} was put back.`;
        });
      }
    } else {
      // Folders first, so that what is in them has a place.
      const names = [...new Set([...was.controls.keys(), ...now.controls.keys()])].sort();

      for (const name of names) {
        // It can be gone with the folder that held it.
        const current = await readItem(path.join(file, name));

        if (isSame(was.controls.get(name), current)) continue;

        await attempt(`${inside}/${name}`, async () => {
          await putBack(path.join(file, name), was.controls.get(name));

          return `${inside}/${name} was put back.`;
        });
      }
    }
  }

  return undone;
}

// Where commands run now, by folder. Global, like the approvals.
const held = (globalThis.ownaiGitGuard ??= new Map());

async function start(folder) {
  const before = await readGits(folder);
  const state = { before, undone: new Set(), last: Promise.resolve() };
  let isPlanned = false;

  // One at a time, so that two do not put the same file back.
  state.check = () => {
    state.last = state.last.then(async () => {
      isPlanned = false;

      for (const line of await restoreGits(folder, before)) state.undone.add(line);
    }).catch((error) => console.warn("git:", error.message));

    return state.last;
  };

  /*
   * On Windows the read-only mount can be passed by, so a write is undone
   * as it happens, before git on this computer reads it. Not on macOS:
   * there a command could swap in a link while a file is put back.
   */
  if (process.platform === "win32") {
    try {
      state.watcher = watch(folder, { recursive: true }, (_, name) => {
        if (!isPlanned && GIT_PATH.test(name ?? "")) {
          isPlanned = true;
          state.check();
        }
      });
      state.watcher.on("error", () => {});
    } catch (error) {
      console.warn("git:", error.message);
    }
  }

  return state;
}

/*
 * Server only. Call before a container can write to folder, and finish()
 * when it has ended. Returns { keep, finish }:
 *
 *   keep      the .git folders and files to mount read-only
 *   finish()  resolves to a line for each change that was undone
 */
export async function guardGit(folder) {
  // Commands of two chats can run at once. They share what was there first.
  let shared = held.get(folder);

  if (!shared) held.set(folder, (shared = { users: 0, ready: start(folder) }));

  // Counted before waiting, so that the other cannot close it meanwhile.
  shared.users += 1;

  const state = await shared.ready.catch((error) => {
    held.delete(folder);
    throw error;
  });

  // Docker reads a comma or a quote as the end of a path.
  const keep = [...state.before]
    .filter(([inside, { item }]) => item.type !== "link" && !/[,"]/.test(inside))
    .map(([inside]) => inside);

  return {
    keep,

    async finish() {
      await state.check();
      shared.users -= 1;

      if (!shared.users) {
        state.watcher?.close();
        held.delete(folder);
      }

      return [...state.undone];
    },
  };
}

// For the output of the command or install, or "".
export const undoneNote = (lines) =>
  lines.length
    ? `OwnAI Studio undid changes to Git, which commands must not make:\n${lines.join("\n")}`
    : "";
