import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { fitMessages } from "../lib/chat/buildMessages.js";
import { matchCommands, readCommand } from "../lib/chat/commands.js";
import {
  alwaysScope,
  askApproval,
  decide,
  endAlways,
  isAlwaysApproved,
} from "../lib/commands/approvals.js";
import { cleanOutput, resultText, showHidden } from "../lib/commands/commandText.js";
import { commandToolset } from "../lib/commands/commandToolset.js";
import { dockerArguments } from "../lib/commands/docker.js";
import { readFolder } from "../lib/commands/folder.js";
import { listeningPort, previewArguments } from "../lib/commands/preview.js";
import { openProxy, withoutSignIn } from "../lib/commands/previewProxy.js";
import { previewTargets } from "../lib/commands/previewTargets.js";
import { isImageName } from "../lib/commands/settings.js";

const root = mkdtempSync(path.join(tmpdir(), "ownai-commands-"));
const project = path.join(root, "project");
const app = path.join(root, "app");

mkdirSync(project);
mkdirSync(path.join(app, "inside"), { recursive: true });

after(() => rmSync(root, { recursive: true, force: true }));

const settings = { folder: "/project", image: "node:24-bookworm-slim" };

// Runs one round of calls. decideAll answers each approval.
async function use(options, calls, decision = "approved", signal) {
  const ran = [];
  const events = [];

  const toolset = commandToolset({
    chatId: "chat",
    load: async () => settings,
    findProblem: async () => null,
    run: async ({ command }) => {
      ran.push(command);
      return { exitCode: 0, output: `did ${command}`, seconds: 1, problem: null };
    },
    ask: () => ({ id: "approval", decision: Promise.resolve(decision) }),
    ...options,
  });

  const iterator = toolset.use(calls, signal);
  let next = await iterator.next();

  while (!next.done) {
    events.push(next.value.step);
    next = await iterator.next();
  }

  return { ran, events, results: next.value };
}

const call = (command, name = "run_command") => ({
  id: "1",
  name,
  args: { command, reason: "To see" },
});

test("runs a command only after it was approved", async () => {
  const { ran, events, results } = await use({}, [call("ls")]);

  assert.deepEqual(ran, ["ls"]);
  assert.deepEqual(
    events.map(({ status }) => status),
    ["waiting", "running", "done"],
  );
  assert.match(results[0], /did ls/);
});

test("does not run what was denied or not decided", async () => {
  for (const [decision, status] of [
    ["denied", "denied"],
    ["late", "failed"],
    [undefined, "failed"],
    [true, "denied"],
  ]) {
    const { ran, events } = await use({}, [call("ls")], decision ?? "late");

    assert.deepEqual(ran, []);
    assert.equal(events.at(-1).status, status);
  }
});

test("does not run when the settings changed while it waited", async () => {
  for (const later of [
    { ...settings, folder: "/other" },
    { ...settings, image: "other" },
    { problem: "Turned off" },
  ]) {
    const answers = [settings, later];
    const { ran, events } = await use({ load: async () => answers.shift() }, [
      call("ls"),
    ]);

    assert.deepEqual(ran, []);
    assert.equal(events.at(-1).status, "failed");
  }
});

test("asks for nothing when Docker can't run it", async () => {
  const { ran, events } = await use(
    { findProblem: async () => "Docker is not running." },
    [call("ls")],
  );

  assert.deepEqual(ran, []);
  assert.deepEqual(
    events.map(({ status, problem }) => [status, problem]),
    [["failed", "Docker is not running."]],
  );
});

test("refuses other tools, broken calls and too many", async () => {
  const { ran, results } = await use({}, [
    call("ls", "delete_all"),
    { id: "2", name: "run_command", args: null },
    { id: "3", name: "run_command", args: { command: " " } },
    call("a\0b"),
    call("fifth"),
  ]);

  assert.deepEqual(ran, []);
  assert.equal(results.length, 5);
});

test("an approval belongs to one chat and works once", async () => {
  const { id, decision } = askApproval({ chatId: "one", command: "ls" });

  assert.equal(decide({ chatId: "two", id, isApproved: true }), false);
  assert.equal(decide({ chatId: "one", id: "other", isApproved: true }), false);
  assert.equal(decide({ chatId: "one", id, isApproved: true }), true);
  assert.equal(decide({ chatId: "one", id, isApproved: true }), false);
  assert.equal(await decision, "approved");
});

test("an approval ends with the answer, and after some time", async () => {
  const controller = new AbortController();
  const stopped = askApproval({ chatId: "one" }, controller.signal);

  controller.abort();

  await assert.rejects(stopped.decision);
  assert.equal(
    decide({ chatId: "one", id: stopped.id, isApproved: true }),
    false,
  );

  const late = askApproval({ chatId: "one" }, undefined, 5);
  const keepAlive = setTimeout(() => {}, 1000);

  assert.equal(await late.decision, "late");
  clearTimeout(keepAlive);
});

test("the container is closed off", () => {
  const command = "echo $(whoami); rm -rf /";
  const args = dockerArguments({ name: "n", ...settings, command });

  for (const wanted of [
    "--network=none",
    "--read-only",
    "--pull=never",
    "--rm",
  ]) {
    assert.ok(args.includes(wanted), wanted);
  }

  assert.ok(!args.some((text) => /privileged|docker\.sock/.test(text) && !/no-new-privileges/.test(text)));
  assert.equal(args.filter((text) => text.includes("/project")).length, 1);

  // One argument by itself, so nothing on this computer reads it.
  assert.ok(args.includes(command));
});

test("image names can't be options", () => {
  assert.ok(isImageName("node:24-bookworm-slim"));
  assert.ok(isImageName("ghcr.io/someone/tools:1"));
  assert.ok(!isImageName("--privileged"));
  assert.ok(!isImageName("node -v"));
  assert.ok(!isImageName(""));
});

test("only a folder of its own can be used", async () => {
  const places = { app, home: homedir(), system: [] };
  const read = (text) => readFolder(text, places);

  assert.ok((await read(project)).folder);

  for (const text of [
    "",
    "project",
    path.join(root, "missing"),
    path.parse(root).root,
    homedir(),
    root,
    app,
    path.join(app, "inside"),
  ]) {
    const { folder, problem } = await read(text);

    assert.equal(folder, undefined, text);
    assert.ok(problem, text);
  }

  assert.ok((await readFolder(project, { ...places, system: [root] })).problem);
});

test("shows what is hidden in a command", () => {
  const shown = showHidden("ls\u202e\u200b\r");

  assert.match(shown, /u\{202e\}/i);
  assert.match(shown, /u\{200b\}/i);
  assert.ok(!/[\u202e\u200b\r]/.test(shown));
  assert.equal(showHidden("echo سلام\n\tls"), "echo سلام\n\tls");
});

test("cleans and shortens the output", () => {
  assert.equal(cleanOutput("\u001b[31mred\u001b[0m\n"), "red\n".trimEnd());

  const long = cleanOutput(`start${"x".repeat(50_000)}end`);

  assert.ok(long.length < 10_000);
  assert.ok(long.startsWith("start") && long.endsWith("end"));
});

test("tells the model when a command did not run", () => {
  assert.match(resultText({ status: "denied" }), /denied|not run/i);
  assert.match(resultText({ status: "failed", problem: "No Docker" }), /No Docker/);
});

test("later questions include the commands of an answer", () => {
  const { messages } = fitMessages({
    messages: [
      { role: "user", content: "How many files?" },
      {
        role: "assistant",
        content: "",
        commands: [
          { command: "ls", reason: "Look", status: "done", exitCode: 0, output: "a b" },
        ],
      },
      { role: "user", content: "And now?" },
    ],
    maxContext: 8000,
    maxReply: 500,
  });

  assert.deepEqual(
    messages.map(({ role }) => role),
    ["user", "assistant", "tool", "user"],
  );
  assert.equal(messages[1].tool_calls[0].id, messages[2].tool_call_id);
  assert.match(messages[2].content, /a b/);
});

test("/run is only for people who can use it", () => {
  assert.equal(readCommand("/run"), null);
  assert.equal(readCommand("/run", true).name, "run");
  assert.ok(!matchCommands("/").some(({ name }) => name === "run"));
  assert.ok(matchCommands("/", true).some(({ name }) => name === "run"));
});

// Approves one command of a chat, and the next ones with it.
async function approveAlways(chatId, scope) {
  const { folder, image } = settings;
  const { id } = askApproval({ chatId, command: "ls", folder, image });

  decide({
    chatId,
    id,
    isApproved: true,
    remember: { scope, sessionId: "s" },
  });
}

const admin = { role: "admin", status: "active" };
const signedIn = async () => ({ user: admin, isLocked: false });

test("always approve counts for one chat, folder and image", async () => {
  await approveAlways("here", "chat");

  const here = { chatId: "here", ...settings };

  assert.equal(await isAlwaysApproved(here, signedIn), true);
  assert.equal(
    await isAlwaysApproved({ ...here, chatId: "other" }, signedIn),
    false,
  );

  // Another folder ends it, also when the first one comes back.
  assert.equal(
    await isAlwaysApproved({ ...here, folder: "/other" }, signedIn),
    false,
  );
  assert.equal(await isAlwaysApproved(here, signedIn), false);
});

test("always approve waits while locked and ends with the sign-in", async () => {
  await approveAlways("locks", "chat");

  const chat = { chatId: "locks", ...settings };
  const locked = async () => ({ user: admin, isLocked: true });

  assert.equal(await isAlwaysApproved(chat, locked), false);
  assert.equal(await isAlwaysApproved(chat, signedIn), true);
  assert.equal(
    await isAlwaysApproved(chat, async () => ({ user: null })),
    false,
  );
  assert.equal(alwaysScope("locks"), null);
});

test("always approve for an answer ends with it", async () => {
  await approveAlways("answer", "answer");
  await approveAlways("chat", "chat");

  endAlways("answer", "answer");
  endAlways("chat", "answer");

  assert.equal(alwaysScope("answer"), null);
  assert.equal(alwaysScope("chat"), "chat");

  endAlways("chat");
  assert.equal(alwaysScope("chat"), null);
});

test("denying never approves the next ones", () => {
  const { id } = askApproval({ chatId: "no", ...settings });

  decide({
    chatId: "no",
    id,
    isApproved: false,
    remember: { scope: "chat", sessionId: "s" },
  });

  assert.equal(alwaysScope("no"), null);
});

test("shows that a command ran without being asked about", async () => {
  const { ran, events } = await use(
    {
      isAlways: async () => true,
      ask: () => assert.fail("asked"),
    },
    [call("ls")],
  );

  assert.deepEqual(ran, ["ls"]);
  assert.ok(events.every((step) => step.status !== "waiting"));
  assert.equal(events.at(-1).isAuto, true);
});

test("stops while Docker is slow to answer", async () => {
  const controller = new AbortController();

  setTimeout(() => controller.abort(new Error("stopped")), 5);

  await assert.rejects(
    use(
      { findProblem: () => new Promise(() => {}) },
      [call("ls")],
      "approved",
      controller.signal,
    ),
    /stopped/,
  );
});

test("a preview is closed off and can't change the folder", () => {
  const args = previewArguments({
    name: "n",
    ...settings,
    dir: "my site",
    command: "node app.js",
  });

  for (const wanted of ["--network=none", "--read-only", "--pull=never", "--rm"]) {
    assert.ok(args.includes(wanted), wanted);
  }

  assert.match(args.find((text) => text.includes("/project")), /,readonly$/);
  assert.ok(!args.some((text) => /^(-p|--publish)/.test(text)));
  assert.ok(args.includes("--workdir=/work/my site"));
});

test("finds what can be previewed", async () => {
  const folder = path.join(root, "previews");
  const add = (name, text = "") => {
    mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    writeFileSync(path.join(folder, name), text);
  };

  add("app.js");
  add("a-site/index.html");
  add("a-site/main.js");
  add("b-start/package.json", '{"scripts":{"start":"node x.js"}}');
  add("c-broken/package.json", "{");
  add("node_modules/index.js");
  add(".hidden/index.html");

  assert.deepEqual(await previewTargets(folder), [
    { dir: "", command: "node app.js" },
    { dir: "a-site", command: null },
    { dir: "b-start", command: "npm start" },
  ]);
});

test("an app of Vite can be previewed once it has its packages", async () => {
  const folder = path.join(root, "vite");
  const vite = path.join(folder, "app");
  const command = async () => (await previewTargets(folder))[0]?.command;

  mkdirSync(vite, { recursive: true });
  writeFileSync(path.join(vite, "index.html"), "");
  writeFileSync(
    path.join(vite, "package.json"),
    JSON.stringify({ scripts: { dev: "vite", preview: "vite preview" } }),
  );

  assert.equal(await command(), undefined);

  mkdirSync(path.join(vite, "node_modules"));
  assert.equal(await command(), "npm run dev");

  mkdirSync(path.join(vite, "dist"));
  assert.equal(await command(), "npm run preview");
});

test("finds the port that an app listens on", () => {
  const line = (port, state) =>
    `   0: 0100007F:${port.toString(16).toUpperCase().padStart(4, "0")} 00000000:0000 ${state} 00000000:00000000`;

  assert.equal(listeningPort("  sl  local_address rem_address   st"), null);
  assert.equal(listeningPort(line(5000, "01")), null);
  assert.equal(listeningPort(line(8080, "0A")), 8080);
  assert.equal(listeningPort([line(80, "0A"), line(3000, "0A")].join("\n")), 3000);
});

test("a preview never gets the sign-in of this app", async () => {
  assert.equal(withoutSignIn("ownai_session=secret"), undefined);
  assert.equal(withoutSignIn("a=1; ownai_session=secret; b=2"), "a=1; b=2");

  const app = http.createServer((req, res) =>
    res.end(JSON.stringify(req.headers)),
  );

  await new Promise((resolve) => app.listen(0, "127.0.0.1", resolve));

  const host = "preview-x.localhost";
  const proxy = await openProxy({
    name: "n",
    port: 3000,
    host,
    connect: () => net.connect(app.address().port, "127.0.0.1"),
  });
  const { port } = new URL(proxy.url);

  const get = (name) =>
    new Promise((resolve, reject) =>
      http
        .get(
          {
            host: "127.0.0.1",
            port,
            headers: { host: `${name}:${port}`, cookie: "ownai_session=secret" },
          },
          async (res) => {
            let text = "";

            for await (const part of res) text += part;
            resolve({ status: res.statusCode, text });
          },
        )
        .on("error", reject),
    );

  try {
    const { status, text } = await get(host);

    assert.equal(status, 200);
    assert.doesNotMatch(text, /secret/);
    assert.equal(JSON.parse(text).host, "localhost:3000");

    // Another page could only guess the name.
    assert.equal((await get("localhost")).status, 403);
  } finally {
    proxy.close();
    app.close();
    app.closeAllConnections();
  }
});
