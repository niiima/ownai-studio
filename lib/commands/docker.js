import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";

import { cleanOutput } from "./commandText.js";
import { asCommand } from "./folderLock.js";
import { guardGit, undoneNote } from "./gitGuard.js";

export const DEFAULT_IMAGE = "node:24-bookworm-slim";

const MAX_SECONDS = 120;

// How long Stop waits for Docker to end a container.
const STOP_WAIT = 5000;

// Of each end of an output, in bytes. cleanOutput makes it shorter.
const KEPT_BYTES = 64 * 1024;

// The folder inside the container.
export const WORKDIR = "/work";

/*
 * Ends the container from the inside, also when this app is not there any
 * more to do it. The command is an argument, so that nothing in it can
 * change this line.
 */
const WITH_LIMIT = `(sleep ${MAX_SECONDS + 10}; kill -9 -1) >/dev/null 2>&1 & exec /bin/sh -c "$1"`;

// Files that a command makes should belong to the person on Linux too.
function userOf() {
  const uid = process.getuid?.();

  return uid ? `${uid}:${process.getgid()}` : "1000:1000";
}

/*
 * What every container of this app is started with. It has no network and
 * no rights, and can only change /tmp, and the folder unless isReadOnly.
 * keep: paths in the folder that it cannot change, see gitGuard.js.
 * memory, tmp: in gigabytes. canRunTmp: programs in /tmp can be started.
 */
export const closedOff = ({
  name,
  label,
  folder,
  isReadOnly,
  keep = [],
  memory = 1,
  tmp = 0.25,
  canRunTmp,
  cpus = 2,
  processes = 256,
}) => [
  "run",
  "--rm",
  "--init",
  `--name=${name}`,
  `--label=ownai-studio=${label}`,
  // Nothing is downloaded without the admin.
  "--pull=never",
  "--log-driver=none",
  "--network=none",
  "--read-only",
  `--tmpfs=/tmp:rw,${canRunTmp ? "exec," : ""}nosuid,nodev,size=${tmp * 1024}m,mode=1777`,
  "--cap-drop=ALL",
  "--security-opt=no-new-privileges",
  `--user=${userOf()}`,
  `--memory=${memory}g`,
  `--memory-swap=${memory}g`,
  `--cpus=${cpus}`,
  `--pids-limit=${processes}`,
  `--mount=type=bind,source=${folder},target=${WORKDIR}${isReadOnly ? ",readonly" : ""}`,
  ...keep.map(
    (inside) =>
      `--mount=type=bind,source=${path.join(folder, inside)},target=${WORKDIR}/${inside},readonly`,
  ),
  "--env=HOME=/tmp",
  "--entrypoint=/bin/sh",
];

// The arguments of docker for one command.
export const dockerArguments = ({ name, image, folder, keep, command }) => [
  ...closedOff({ name, label: "command", folder, keep }),
  `--workdir=${WORKDIR}`,
  image,
  "-c",
  WITH_LIMIT,
  "sh",
  command,
];

// { code, output } of a short docker command. Never throws.
export const docker = (args, timeout = 15000) =>
  new Promise((resolve) => {
    execFile(
      "docker",
      args,
      { timeout, windowsHide: true },
      (error, stdout, stderr) =>
        resolve({
          code: error ? error.code || "failed" : 0,
          output: `${stdout}${stderr}`.trim(),
        }),
    );
  });

// Why commands cannot run now, or null.
export async function dockerProblem(image) {
  const { code, output } = await docker([
    "image",
    "inspect",
    "--format={{.Os}}",
    image,
  ]);

  if (code === 0) {
    return output === "linux"
      ? null
      : `The image ${image} is not for Linux containers.`;
  }

  if (code === "ENOENT") return "Docker is not installed on this computer.";

  return /no such image/i.test(output)
    ? `The image ${image} is not on this computer. Get it with: docker pull ${image}`
    : "Docker does not answer. Start Docker Desktop, then try again.";
}

// Keeps the two ends of a long output.
export function createCollector() {
  let head = Buffer.alloc(0);
  let tail = Buffer.alloc(0);
  let dropped = 0;

  return {
    add(chunk) {
      const free = KEPT_BYTES - head.length;

      if (free > 0) head = Buffer.concat([head, chunk.subarray(0, free)]);

      const rest = chunk.subarray(Math.max(0, free));

      if (!rest.length) return;

      tail = Buffer.concat([tail, rest]);

      if (tail.length > 2 * KEPT_BYTES) {
        dropped += tail.length - KEPT_BYTES;
        tail = tail.subarray(-KEPT_BYTES);
      }
    },

    read: () =>
      dropped
        ? `${head}\n[${dropped} bytes are left out here.]\n${tail}`
        : Buffer.concat([head, tail]).toString(),
  };
}

export const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));

/*
 * Server only. Runs one approved command in a new container, unless the
 * folder is being changed, see folderLock.js. Returns
 * { exitCode, output, seconds, problem }. When signal stops it, this waits
 * a few seconds for the container to end. If Docker is slower, it goes on
 * ending it after this has returned.
 *
 * What the command changed of Git is undone, and said in the output.
 */
export const runInDocker = (options, signal, limits) =>
  asCommand(async () => {
    signal?.throwIfAborted();

    const guard = await guardGit(options.folder);

    let ended;
    let result;
    let undone = [];

    try {
      ({ ended, ...result } = await runNow(
        { ...options, keep: guard.keep },
        signal,
        limits,
      ));
    } finally {
      // Not waited for: Docker is slow to stop it.
      if (ended) ended.then(guard.finish);
      else undone = await guard.finish();
    }

    return undone.length
      ? {
          ...result,
          output: [result.output, undoneNote(undone)].filter(Boolean).join("\n"),
        }
      : result;
  });

async function runNow(
  { image, folder, keep, command },
  signal,
  { maxSeconds = MAX_SECONDS, stopWait = STOP_WAIT } = {},
) {
  signal?.throwIfAborted();

  const name = `ownai-command-${randomUUID()}`;
  const collector = createCollector();
  const started = Date.now();

  let isOver = false;
  let isLate = false;

  const child = spawn(
    "docker",
    dockerArguments({ name, image, folder, keep, command }),
    { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
  );

  child.stdout.on("data", collector.add);
  child.stderr.on("data", collector.add);

  // Again and again: at first there may be no container yet.
  const end = async () => {
    for (let count = 0; !isOver && count < 30; count += 1) {
      await docker(["rm", "--force", name]);
      if (!isOver) await wait(300);
    }

    // Docker itself does not answer.
    if (!isOver) child.kill();
  };

  const timer = setTimeout(() => {
    isLate = true;
    end();
  }, maxSeconds * 1000);

  let giveUp;
  let stopTimer;

  const stop = () => {
    end();
    stopTimer = setTimeout(giveUp, stopWait);
  };

  signal?.addEventListener("abort", stop, { once: true });

  let ended;

  const { code, error } = await new Promise((resolve) => {
    const finish = (result) => {
      isOver = true;
      clearTimeout(timer);
      clearTimeout(stopTimer);
      resolve(result);
    };

    // Not over: end() is still at work.
    giveUp = () => {
      ended = new Promise((done) => {
        child.once("close", done);
        child.once("error", done);
      });
      resolve({ error: new Error("Docker is slow to stop it.") });
    };

    child.on("error", (failure) => finish({ error: failure }));
    child.on("close", (status) => finish({ code: status }));
  });

  signal?.removeEventListener("abort", stop);

  const output = cleanOutput(collector.read());
  const seconds = Math.round((Date.now() - started) / 100) / 10;

  if (error) {
    return {
      ended,
      output: "",
      seconds,
      problem:
        error.code === "ENOENT"
          ? "Docker is not installed on this computer."
          : error.message,
    };
  }

  if (isLate) {
    return {
      output,
      seconds,
      problem: `It took longer than ${maxSeconds} seconds and was ended.`,
    };
  }

  // Docker could not start the container.
  if (code === 125) return { output: "", seconds, problem: output };

  return { exitCode: code, output, seconds };
}
