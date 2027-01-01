import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { buildMessages } from "../lib/chat/buildMessages.js";
import { callOf, resultText } from "../lib/commands/commandText.js";
import { commandToolset } from "../lib/commands/commandToolset.js";
import { pathInFolder, readPicture, readSize } from "../lib/commands/pictureFile.js";
import { fitResults, streamWithTools } from "../lib/llama/streamWithTools.js";

const root = mkdtempSync(path.join(tmpdir(), "ownai-pictures-"));
const folder = path.join(root, "folder");

after(() => rmSync(root, { recursive: true, force: true }));

// The beginning of a PNG, which has its size.
function png(width, height) {
  const data = Buffer.alloc(40);

  data.write("89504e470d0a1a0a0000000d49484452", "hex");
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);

  return data;
}

mkdirSync(path.join(folder, "site"), { recursive: true });
writeFileSync(path.join(folder, "chart.png"), png(64, 32));
writeFileSync(path.join(folder, "large.png"), png(4000, 2000));
writeFileSync(path.join(folder, "notes.txt"), "text");
writeFileSync(path.join(folder, "drawing.svg"), "<svg/>");
writeFileSync(path.join(root, "secret.png"), png(8, 8));

const noConvert = async () => assert.fail("nothing to convert");

test("paths of the model stay in the folder", () => {
  assert.equal(pathInFolder("/work/site/a.png"), "site/a.png");
  assert.equal(pathInFolder("./site//a.png"), "site/a.png");
  assert.equal(pathInFolder("site\\a.png"), "site/a.png");
  assert.equal(pathInFolder("/work/"), "");
  assert.equal(pathInFolder("."), "");

  for (const outside of [
    "../a.png",
    "site/../../a.png",
    "/etc/a.png",
    "/work/../a.png",
    "C:\\a.png",
    "a.png:hidden",
    "a\0.png",
  ]) {
    assert.equal(pathInFolder(outside), null, outside);
  }
});

test("the size of a picture is read from it", () => {
  const jpeg = Buffer.from("ffd8ffe00004000affc0000b08002000400101110000000000", "hex");

  assert.deepEqual(readSize(png(64, 32)), { type: "image/png", width: 64, height: 32 });
  assert.deepEqual(readSize(jpeg), { type: "image/jpeg", width: 64, height: 32 });
  assert.equal(readSize(Buffer.from("text")), null);
  assert.equal(readSize(Buffer.alloc(0)), null);
  // It must end, also for a broken one.
  assert.equal(readSize(Buffer.from("ffd8ffe00000ffe0000000000000", "hex")), null);
});

test("a picture of the folder is read", async () => {
  const { file } = await readPicture(folder, "/work/chart.png", noConvert);

  assert.equal(file.name, "chart.png");
  assert.equal(file.tokens, 2);
  assert.match(file.data, /^data:image\/png;base64,/);

  for (const [name, type] of [
    ["large.png", "image/png"],
    ["drawing.svg", "image/svg+xml"],
  ]) {
    const made = await readPicture(folder, name, async (data, given) => {
      assert.equal(given, type);
      return { type: "image/jpeg", data: Buffer.from("x"), width: 64, height: 32 };
    });

    assert.match(made.file.data, /^data:image\/jpeg/);
  }

  for (const name of ["notes.txt", "missing.png", "site", ".", "../secret.png"]) {
    const { file: none, problem } = await readPicture(folder, name, noConvert);

    assert.equal(none, undefined);
    assert.ok(problem, name);
  }
});

test("a link does not lead out of the folder", async () => {
  // Windows makes this kind without special rights.
  symlinkSync(root, path.join(folder, "out"), "junction");

  const { file } = await readPicture(folder, "out/secret.png", noConvert);

  assert.equal(file, undefined);
});

const settings = { folder, image: "node:24-bookworm-slim" };
const shot = { kind: "image", name: "Screenshot of /.jpg", data: "data:image/jpeg;base64,QQ==", tokens: 1000 };

async function use(call, { decision = "approved", ...options } = {}) {
  const looked = [];
  const asked = [];

  const toolset = commandToolset({
    chatId: "chat",
    load: async () => settings,
    findProblem: async () => null,
    run: async () => assert.fail("no command may run"),
    findTargets: async () => [
      { dir: "", command: null },
      { dir: "site", command: "node app.js" },
    ],
    look: async (request) => {
      looked.push(request);
      return { file: shot, output: "Console error: x is not defined" };
    },
    ask: (request) => {
      asked.push(request);
      return { id: "approval", decision: Promise.resolve(decision) };
    },
    ...options,
  });

  const events = [];
  const iterator = toolset.use([{ id: "1", ...call }]);
  let next = await iterator.next();

  while (!next.done) {
    events.push(next.value);
    next = await iterator.next();
  }

  return {
    looked,
    asked,
    steps: events.filter(({ type }) => type === "commands").map(({ step }) => step),
    files: events.filter(({ type }) => type === "file").map(({ file }) => file),
    result: next.value[0],
  };
}

const look = (args) => ({
  name: "look_at_preview",
  args: { page: "/", reason: "To see it", ...args },
});

test("a picture is shown without asking", async () => {
  const call = { name: "show_picture", args: { path: "chart.png" } };
  const { asked, steps, files, result } = await use(call);

  assert.deepEqual(asked, []);
  assert.deepEqual(steps.map(({ status }) => status), ["running", "done"]);
  assert.equal(steps.at(-1).tool, "show_picture");
  assert.equal(files[0].name, "chart.png");
  assert.equal(result.files[0], files[0]);

  const blind = await use(call, { seesImages: false });

  assert.equal(blind.files.length, 1);
  assert.equal(typeof blind.result, "string");
});

test("the preview is opened only after it was approved", async () => {
  const { looked, steps, files, result } = await use(look({ folder: "/work/site", phone: true }));

  assert.deepEqual(steps.map(({ status }) => status), ["waiting", "running", "done"]);
  assert.equal(steps[0].app, "node app.js");
  assert.equal(steps.at(-1).app, undefined);
  assert.equal(steps.at(-1).dir, "site");
  assert.equal(looked[0].target.dir, "site");
  assert.equal(looked[0].isPhone, true);
  assert.deepEqual(files, [shot]);
  assert.match(result.text, /x is not defined/);

  for (const decision of ["denied", "late"]) {
    const other = await use(look(), { decision });

    assert.deepEqual(other.looked, []);
    assert.deepEqual(other.files, []);
  }
});

test("an app that changed while it waited is not opened", async () => {
  const answers = [[{ dir: "", command: "node a.js" }], [{ dir: "", command: "node b.js" }]];
  const { looked, steps } = await use(look(), { findTargets: async () => answers.shift() });

  assert.deepEqual(looked, []);
  assert.match(steps.at(-1).problem, /changed/);
});

test("only pages of the preview can be opened", async () => {
  for (const page of ["//other.example", "/\\other.example", "http://other.example/", "app", ""]) {
    const { asked, result } = await use(look({ page }));

    assert.deepEqual(asked, [], page);
    assert.match(result, /not valid/);
  }

  const { result } = await use(look({ folder: "elsewhere" }));

  assert.match(result, /\., site/);
});

test("a model that can't see images is not offered to look", async () => {
  const names = (seesImages) =>
    commandToolset({ seesImages }).tools.map((tool) => tool.function.name);

  assert.deepEqual(names(true), ["run_command", "show_picture", "look_at_preview"]);
  assert.deepEqual(names(false), ["run_command", "show_picture"]);

  const { asked, result } = await use(look(), { seesImages: false });

  assert.deepEqual(asked, []);
  assert.match(result, /not valid/);
});

test("what was called is told again in the next question", () => {
  assert.deepEqual(callOf({ command: "ls" }), {
    name: "run_command",
    args: { command: "ls", reason: "" },
  });
  assert.deepEqual(
    callOf({ tool: "look_at_preview", command: "/", dir: "site", isPhone: true, reason: "x" }),
    { name: "look_at_preview", args: { page: "/", folder: "site", phone: true, reason: "x" } },
  );

  const denied = resultText({ tool: "look_at_preview", status: "denied" }, 100);

  assert.match(denied, /not opened/);

  const sent = buildMessages({
    messages: [
      { role: "user", content: "Make a page" },
      {
        role: "assistant",
        content: "Here it is.",
        commands: [{ id: 1, tool: "show_picture", command: "a.png", status: "done" }],
        files: [shot],
      },
      { role: "user", content: "Make it blue" },
    ],
    seesImages: true,
  });

  const called = sent.find(({ tool_calls }) => tool_calls).tool_calls[0];

  assert.equal(called.function.name, "show_picture");
  assert.deepEqual(
    sent.at(-1).content.map(({ type }) => type),
    ["image_url", "text"],
  );
  assert.match(sent.at(-1).content[1].text, /Screenshot of \/\.jpg.*\n\nMake it blue$/s);
});

test("the model gets the newest pictures, as a message of the user", async () => {
  const requests = [];

  async function* stream({ messagesFor, maxContext }) {
    requests.push(await messagesFor(maxContext));

    yield requests.length < 5
      ? {
          type: "end",
          reason: "tool_calls",
          toolCalls: [{ id: "c", name: "look", arguments: "{}" }],
        }
      : { type: "end", reason: "stop" };
  }

  const toolset = {
    tools: [],
    tokens: 0,
    instructions: () => "",
    maxRounds: 10,
    lastNote: "",
    use: async function* () {
      return [{ text: "Taken", files: [shot] }];
    },
  };

  const answer = streamWithTools(
    {
      payload: { max_tokens: 1000 },
      messagesFor: () => [{ role: "user", content: "Look" }],
      maxContext: 16000,
      toolset,
    },
    undefined,
    "",
    stream,
  );

  for await (const _ of answer);

  const last = requests.at(-1);
  const pictures = last.filter(({ content }) => Array.isArray(content));

  assert.equal(pictures.length, 2);
  assert.equal(pictures[0].role, "user");
  assert.equal(last.at(-1), pictures[1]);
  assert.equal(last.at(-2).content, "Taken");
  assert.equal(last.filter(({ content }) => /left out/.test(content)).length, 2);
});

test("results make room for the newest picture", () => {
  const picture = () => ({
    role: "user",
    content: [{ type: "image_url", image_url: { url: shot.data } }],
  });
  const result = (text) => ({ role: "tool", content: text });

  const fitted = fitResults(
    [result("old ".repeat(3000)), picture(), result("new ".repeat(300)), picture()],
    400,
  );

  assert.equal(typeof fitted[1].content, "string");
  assert.ok(fitted[0].content.length < 1000);
  assert.ok(Array.isArray(fitted[3].content));
  assert.ok(fitted[2].content.length > 200);
});
