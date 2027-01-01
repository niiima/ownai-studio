import { docker } from "./docker.js";

/*
 * Keeps commands out of the folder while a project is added to it or gets
 * its packages. A command could otherwise put a link where files are about
 * to be written, and so lead them out of the folder.
 *
 * Global, like the approvals.
 */
const held = (globalThis.ownaiFolder ??= { commands: 0, change: null });

const BUSY = {
  import: "A project is being added to the folder. Try again when it is done.",
  install: "Packages are being installed. Try again when that is done.",
};

// For a command. run() is not called while the folder is being changed.
export async function asCommand(run) {
  if (held.change) return { output: "", seconds: 0, problem: BUSY[held.change] };

  held.commands += 1;

  try {
    return await run();
  } finally {
    held.commands -= 1;
  }
}

// A stopped command can go on for a moment after its answer has ended.
async function isCommandRunning() {
  const { code, output } = await docker([
    "ps",
    "--quiet",
    "--filter=label=ownai-studio=command",
  ]);

  return code === 0 && Boolean(output);
}

/*
 * Server only. Takes the folder for "import" or "install". Returns
 * { release }, or { problem }.
 */
export async function takeFolder(kind, isRunning = isCommandRunning) {
  if (held.change) return { problem: BUSY[held.change] };

  held.change = kind;

  const release = () => {
    held.change = null;
  };

  let isBusy = true;

  try {
    isBusy = held.commands > 0 || (await isRunning());
  } finally {
    if (isBusy) release();
  }

  return isBusy
    ? { problem: "A command is running in the folder. Try again when it has ended." }
    : { release };
}
