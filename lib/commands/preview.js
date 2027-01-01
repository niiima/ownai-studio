import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";

import { cleanOutput } from "./commandText.js";
import {
  closedOff,
  createCollector,
  docker,
  dockerProblem,
  wait,
  WORKDIR,
} from "./docker.js";
import { openProxy } from "./previewProxy.js";
import { isFolder } from "./projectFiles.js";

const MAX_MINUTES = 60;

// How long an app may take until it listens.
const START_TIME = 30 * 1000;

// With packages it has much more to read first.
const LONG_START_TIME = 90 * 1000;

/*
 * Where tools write while an app runs. Each gets an empty folder in memory
 * over it, because the project itself can't be changed. install.js makes
 * them.
 */
const CACHES = [
  "node_modules/.vite",
  "node_modules/.vite-temp",
  "node_modules/.cache",
  ".next/cache",
];

const MAX_OUTPUT = 4000;

// A server for a folder of pages. It runs inside the container as well.
const PAGES = `
const http = require("http"), fs = require("fs"), path = require("path");
const types = { html: "text/html", css: "text/css", js: "text/javascript", mjs: "text/javascript", json: "application/json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", ico: "image/x-icon", woff2: "font/woff2", wasm: "application/wasm", mp3: "audio/mpeg", mp4: "video/mp4", txt: "text/plain" };
http.createServer((req, res) => {
  let file;
  try { file = path.join(process.cwd(), path.normalize("/" + decodeURIComponent(req.url.split("?")[0]))); } catch { res.writeHead(400); return res.end(); }
  if (fs.statSync(file, { throwIfNoEntry: false })?.isDirectory()) file = path.join(file, "index.html");
  const type = types[path.extname(file).slice(1).toLowerCase()] || "application/octet-stream";
  fs.createReadStream(file)
    .on("open", () => res.writeHead(200, { "Content-Type": /^text|json|javascript/.test(type) ? type + "; charset=utf-8" : type, "Cache-Control": "no-store" }))
    .on("error", () => { res.writeHead(404, { "Content-Type": "text/plain" }); res.end("Not found"); })
    .pipe(res);
}).listen(3000);
`;

/*
 * Ends the container after an hour, and when this app is gone: then its
 * end of the input closes. The command is an argument, so that nothing in
 * it can change this line.
 */
const WITH_LIMITS = `exec 3<&0; (cat <&3; kill -9 -1) >/dev/null 2>&1 & (sleep ${MAX_MINUTES * 60}; kill -9 -1) >/dev/null 2>&1 & exec "$@" </dev/null 3<&-`;

// The arguments of docker for a preview. It can't change the folder.
export const previewArguments = ({
  name,
  image,
  folder,
  dir,
  command,
  hasPackages,
  caches = [],
}) => {
  const workdir = dir ? `${WORKDIR}/${dir}` : WORKDIR;

  const [run, ...options] = closedOff({
    name,
    label: "preview",
    folder,
    isReadOnly: true,
    memory: hasPackages ? 2 : 1,
  });

  return [
    run,
    "--interactive",
    ...options,
    ...caches.map(
      (cache) =>
        `--tmpfs=${workdir}/${cache}:rw,nosuid,nodev,size=256m,mode=1777`,
    ),
    `--workdir=${workdir}`,
    "--env=PORT=3000",
    image,
    "-c",
    WITH_LIMITS,
    "sh",
    ...(command ? ["/bin/sh", "-c", command] : ["node", "-e", PAGES]),
  ];
};

// The port that an app listens on, from /proc/net/tcp and tcp6, or null.
export function listeningPort(text) {
  const ports = text
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter((fields) => fields[3] === "0A")
    .map((fields) => parseInt(fields[1].split(":").pop(), 16));

  return ports.includes(3000) ? 3000 : ports.sort((a, b) => a - b)[0] ?? null;
}

/*
 * The one preview there can be. Global, like the approvals.
 *
 *   dir, command  see previewTargets.js
 *   status        "starting", "running" or "ended"
 *   url           while it runs
 *   problem       why it ended, when nobody stopped it
 *   output        what the app wrote, when it ended by itself
 */
const held = (globalThis.ownaiPreview ??= { current: null });

export function readPreview() {
  if (!held.current) return null;

  const { dir, command, status, url, problem, output } = held.current;

  return { dir, command, status, url, problem, output };
}

// Ends it, also while it starts. Returns whether there was one.
export function stopPreview() {
  const { current } = held;

  held.current = null;
  current?.end();

  return Boolean(current);
}

/*
 * A preview that is starting. Besides what held has:
 *
 *   started    resolves when it can be opened or has failed
 *   end()      also while it starts
 *   readLog()  the last of what the app wrote
 */
function createPreview({ folder, image, dir, command }) {
  const name = `ownai-preview-${randomUUID()}`;
  const collector = createCollector();

  let child = null;
  let proxy = null;
  let isGone = false;

  const preview = {
    dir,
    command,
    status: "starting",
    readLog: () => cleanOutput(collector.read()).slice(-MAX_OUTPUT),
  };

  const remove = async () => {
    for (let count = 0; child && !isGone && count < 30; count += 1) {
      await docker(["rm", "--force", name]);
      if (!isGone) await wait(300);
    }
  };

  preview.end = () => {
    if (preview.status === "ended") return;

    preview.status = "ended";
    preview.url = undefined;
    proxy?.close();
    child?.stdin.end();
    remove();
  };

  const fail = (problem) => {
    if (preview.status === "ended") return;

    preview.problem = problem;
    preview.output = preview.readLog();
    preview.end();
  };

  const start = async () => {
    const problem = await dockerProblem(image);

    if (problem) return fail(problem);
    if (preview.status === "ended") return;

    const project = path.join(folder, dir);
    const hasPackages = await isFolder(project, "node_modules");
    const found = await Promise.all(
      CACHES.map((cache) => isFolder(project, cache)),
    );

    if (preview.status === "ended") return;

    child = spawn(
      "docker",
      previewArguments({
        name,
        image,
        folder,
        dir,
        command,
        hasPackages,
        caches: CACHES.filter((_, index) => found[index]),
      }),
      { stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
    );

    child.stdin.on("error", () => {});
    child.stdout.on("data", collector.add);
    child.stderr.on("data", collector.add);

    child.on("error", (error) => {
      isGone = true;
      fail(error.message);
    });

    child.on("close", () => {
      isGone = true;
      fail(
        preview.status === "running"
          ? `The app ended, or ran for ${MAX_MINUTES} minutes.`
          : "It ended without opening a website.",
      );
    });

    const startTime = hasPackages ? LONG_START_TIME : START_TIME;
    const until = Date.now() + startTime;

    while (preview.status === "starting") {
      const { code, output } = await docker([
        "exec",
        name,
        "/bin/sh",
        "-c",
        "command -v node >/dev/null || exit 9; cat /proc/net/tcp /proc/net/tcp6 2>/dev/null; exit 0",
      ]);

      if (code === 9) return fail(`The image ${image} has no Node.js.`);

      const port = code === 0 ? listeningPort(output) : null;

      if (port) {
        const opened = await openProxy({
          name,
          port,
          host: `preview-${randomBytes(6).toString("hex")}.localhost`,
        });

        // It was stopped meanwhile.
        if (preview.status === "ended") return opened.close();

        proxy = opened;
        preview.url = opened.url;
        preview.status = "running";

        return;
      }

      if (Date.now() > until) {
        return fail(`It did not open a website within ${startTime / 1000} seconds.`);
      }

      await wait(300);
    }
  };

  preview.started = start();

  return preview;
}

/*
 * Server only. Starts what an admin chose in previewTargets, in place of
 * the one before. Returns when it can be opened or has failed, and then
 * readPreview has the result.
 */
export async function startPreview(target) {
  stopPreview();

  held.current = createPreview(target);

  await held.current.started;
}

/*
 * Server only. Starts a preview beside the one of the person, and ends it
 * after work(url, readLog). Returns what work returned, or
 * { problem, output } when it did not start.
 */
export async function withPreview(target, work, signal) {
  signal?.throwIfAborted();

  const preview = createPreview(target);
  const end = () => preview.end();

  signal?.addEventListener("abort", end, { once: true });

  try {
    await preview.started;
    signal?.throwIfAborted();

    return preview.status === "running"
      ? await work(preview.url, preview.readLog)
      : { problem: preview.problem, output: preview.output };
  } finally {
    signal?.removeEventListener("abort", end);
    end();
  }
}
