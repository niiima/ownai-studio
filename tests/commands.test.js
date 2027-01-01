import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { fitMessages } from "../lib/chat/buildMessages.js";
import { matchCommands, readCommand } from "../lib/chat/commands.js";
import { askApproval, decide } from "../lib/commands/approvals.js";
import { cleanOutput, resultText, showHidden } from "../lib/commands/commandText.js";
import { commandToolset } from "../lib/commands/commandToolset.js";
import { dockerArguments } from "../lib/commands/docker.js";
import { readFolder } from "../lib/commands/folder.js";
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
