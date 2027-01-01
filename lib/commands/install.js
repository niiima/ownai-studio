import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";

import { startFilterProxy } from "../web/filterProxy.js";

import { cleanOutput } from "./commandText.js";
import {
  closedOff,
  createCollector,
  docker,
  dockerProblem,
  wait,
  WORKDIR,
} from "./docker.js";
import { takeFolder } from "./folderLock.js";
import { guardGit, undoneNote } from "./gitGuard.js";
import {
  isFolder,
  projectFolders,
  readPackage,
  sizeOfFile,
} from "./projectFiles.js";
import { INSIDE, openRelay, PROXY_ENV } from "./relay.js";

const MAX_MINUTES = 15;

const MAX_OUTPUT = 4000;

/*
 * What installs a project, as { steps }, or null when it has
 * no packages. steps are commands, and the admin sees them before they run.
 */
export async function installPlan(folder, dir) {
  // Docker reads these as part of its own option.
  if (/[",]/.test(dir)) return null;

  const project = path.join(folder, dir);
  const found = await readPackage(project);

  if (!found) return null;

  const hasPackages = ["dependencies", "devDependencies"].some(
    (key) => Object.keys(found[key] ?? {}).length,
  );

  const tool = (await sizeOfFile(project, "pnpm-lock.yaml")) !== null
    ? "corepack pnpm"
    : (await sizeOfFile(project, "yarn.lock")) !== null
      ? "corepack yarn"
      : "npm";

  const steps = [
    hasPackages && `${tool} install`,
    typeof found.scripts?.build === "string" && `${tool} run build`,
  ].filter(Boolean);

  return steps.length ? { steps } : null;
}

// Server only. All of them in the folder, as [{ dir, steps, isInstalled }].
export async function installPlans(folder) {
  const plans = await Promise.all(
    (await projectFolders(folder)).map(async (dir) => {
      const plan = await installPlan(folder, dir);

      return (
        plan && {
          dir,
          ...plan,
          isInstalled: await isFolder(folder, dir, "node_modules"),
        }
      );
    }),
  );

  return plans.filter(Boolean);
}

/*
 * Folders that tools write to while an app runs. A preview can't change
 * the project, so it gets empty ones over these, see preview.js. They have
 * to be there first.
 */
const MAKE_CACHES =
  "if [ -d node_modules ]; then mkdir -p node_modules/.vite node_modules/.vite-temp node_modules/.cache; fi; if [ -d .next ]; then mkdir -p .next/cache; fi";

// The arguments of docker. project is the only folder it can see.
export const installArguments = ({ name, image, project, keep, steps }) => {
  const [run, ...options] = closedOff({
    name,
    label: "install",
    folder: project,
    keep,
    memory: 4,
    tmp: 2,
    // Corepack puts pnpm there.
    canRunTmp: true,
    cpus: 4,
    processes: 1024,
  });

  return [
    run,
    "--interactive",
    ...options.filter((option) => !option.startsWith("--entrypoint")),
    "--entrypoint=node",
    `--workdir=${WORKDIR}`,
    ...PROXY_ENV,
    "--env=CI=1",
    "--env=COREPACK_ENABLE_DOWNLOAD_PROMPT=0",
    "--env=npm_config_audit=false",
    "--env=npm_config_fund=false",
    "--env=npm_config_update_notifier=false",
    "--env=NEXT_TELEMETRY_DISABLED=1",
    image,
    "-e",
    INSIDE,
    String(MAX_MINUTES * 60),
    [...steps, MAKE_CACHES].join(" && "),
  ];
};

/*
 * The one install there can be. Global, like the preview.
 *
 *   dir, steps  see installPlan
 *   status      "running", "done", "failed" or "stopped"
 *   problem     why it failed
 *   output      the end of what it wrote
 */
const held = (globalThis.ownaiInstall ??= { current: null });

export function readInstall() {
  if (!held.current) return null;

  const { dir, steps, status, problem, collector } = held.current;

  return {
    dir,
    steps,
    status,
    problem,
    output: cleanOutput(collector.read()).slice(-MAX_OUTPUT),
  };
}

// Returns whether there was one to stop.
export function stopInstall() {
  const isRunning = held.current?.status === "running";

  if (isRunning) held.current.stop();

  return isRunning;
}

/*
 * Server only. Starts what installPlan found, after an admin approved it.
 * Returns { problem } when it can't start. Otherwise it goes on after this
 * returns, and readInstall tells how it is.
 */
export async function startInstall({ folder, image, dir, steps }) {
  const project = path.join(folder, dir);
  const lock = await takeFolder("install");

  if (lock.problem) return lock;

  let proxy;
  let guard;

  try {
    const problem =
      (await dockerProblem(image)) ||
      // A link could lead out of the folder. Nothing can change it now.
      ((await isFolder(project)) ? null : "This is not a folder.");

    if (problem) {
      lock.release();

      return { problem };
    }

    // It runs code of packages, which must not leave Git anything to run.
    guard = await guardGit(project);
    proxy = await startFilterProxy();
  } catch (error) {
    await guard?.finish();
    lock.release();
    throw error;
  }

  const name = `ownai-install-${randomUUID()}`;
  const install = {
    dir,
    steps,
    status: "running",
    collector: createCollector(),
  };

  held.current = install;

  const child = spawn(
    "docker",
    installArguments({ name, image, project, keep: guard.keep, steps }),
    { stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
  );

  let isOver = false;

  install.stop = async () => {
    install.isStopped = true;

    for (let count = 0; !isOver && count < 30; count += 1) {
      await docker(["rm", "--force", name]);
      if (!isOver) await wait(300);
    }

    if (!isOver) child.kill();
  };

  const finish = async (code, problem) => {
    if (isOver) return;

    isOver = true;
    proxy.close();

    // Still "running" for the page until this is done.
    const undone = await guard.finish().catch((error) => {
      console.warn("git:", error.message);

      return [];
    });

    if (undone.length) {
      install.collector.add(Buffer.from(`\n${undoneNote(undone)}\n`));
    }

    lock.release();

    install.status = install.isStopped ? "stopped" : code === 0 ? "done" : "failed";

    if (install.status === "failed") {
      install.problem =
        problem ||
        (code === 124
          ? `It took longer than ${MAX_MINUTES} minutes and was ended.`
          : `It ended with an error (${code}).`);
    }
  };

  child.stdin.on("error", () => {});
  child.stderr.on("data", install.collector.add);
  child.on("error", (error) => finish(null, error.message));
  child.on("close", (code) => finish(code));
  openRelay(child, proxy.url);

  return {};
}
