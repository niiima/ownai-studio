import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mock, test } from "node:test";

import {
  findAnswer,
  generate,
  interruptedMessage,
  reserveAnswer,
  stopAnswer,
  watchAnswer,
} from "../lib/llama/answers.js";
import { streamAnswer } from "../lib/llama/streamAnswer.js";

mock.method(console, "error", () => {});

const delta = (content) => ({ choices: [{ delta: { content } }] });
const end = (finish_reason) => ({ choices: [{ delta: {}, finish_reason }] });

// What streamAnswer yields for these server events, or its error.
async function ask(...events) {
  const server = createServer((req, res) => {
    for (const event of events) {
      res.write(
        `data: ${typeof event === "string" ? event : JSON.stringify(event)}\n\n`
      );
    }
    res.end();
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  const received = [];

  try {
    const url = `http://127.0.0.1:${server.address().port}`;

    for await (const event of streamAnswer({}, undefined, url)) {
      received.push(event);
    }
  } catch (error) {
    received.push(error.message);
  } finally {
    server.close();
  }

  return received;
}

const text = { type: "content", content: "Hi" };

test("a complete answer, with usage after the finish reason", async () => {
  assert.deepEqual(
    await ask(delta(null), delta("Hi"), end("stop"), { choices: [] }, "[DONE]"),
    [text, { type: "end", reason: "stop" }]
  );
});

test("an answer cut off by its length limit says so", async () => {
  assert.deepEqual(await ask(delta("Hi"), end("length"), "[DONE]"), [
    text,
    { type: "end", reason: "length" },
  ]);
});

test("an answer that breaks off or reports an error fails", async () => {
  assert.deepEqual(await ask(delta("Hi")), [
    text,
    "The model server stopped before the answer was complete.",
  ]);

  assert.deepEqual(
    await ask(delta("Hi"), { error: { message: "out of memory" } }),
    [text, "out of memory"]
  );
});

// Runs an answer with a stand-in for the model and the database.
async function run(job, stream, { chatId = "chat", during } = {}) {
  const answer = reserveAnswer(chatId, job);
  const saved = [];
  const events = [];

  watchAnswer(answer, (event) => events.push(event));

  await generate(answer, {
    engine: "model",
    stream: async function* (payload, signal) {
      yield* stream(signal);
    },
    save: async (message) => {
      saved.push(message);
      during?.(message);
      return { message, chat: {} };
    },
  });

  return { saved, notice: events.at(-1).notice, events };
}

const broken = async function* () {
  yield text;
  throw new Error("gone");
};

const whole = (reason) =>
  async function* () {
    yield text;
    yield { type: "end", reason };
  };

test("an answer is saved without anyone watching", async () => {
  const answer = reserveAnswer("alone", { type: "answer" });
  const saved = [];

  await generate(answer, {
    engine: "model",
    stream: whole("stop"),
    save: async (message) => (saved.push(message), { message, chat: {} }),
  });

  assert.equal(saved[0].content, "Hi");
  assert.equal(saved[0].cutOff, null);
  assert.equal(findAnswer("alone"), undefined);
});

test("a broken answer is marked", async () => {
  const { saved, notice } = await run({ type: "answer" }, broken);

  assert.equal(saved[0].cutOff, "error");
  assert.match(notice.text, /gone/);
  assert.equal(notice.canRetry, false);
});

test("a broken answer does not replace a good one", async () => {
  const job = { type: "regenerate", messageId: "old" };
  const { saved, notice } = await run(job, broken);

  assert.deepEqual(saved, []);
  assert.equal(notice.canRetry, true);

  const good = await run(job, whole("length"));

  assert.equal(good.saved[0].replaceFrom, "old");
  assert.equal(good.saved[0].cutOff, "length");
  assert.equal(good.notice, null);
});

test("an edit is saved only once its answer starts", async () => {
  const job = { type: "edit", messageId: "old", content: "new", files: [] };

  const down = await run(job, async function* () {
    throw new Error("down");
  });

  assert.deepEqual(down.saved, []);
  assert.equal(down.notice.isEditSaved, false);

  const { saved } = await run(job, whole("stop"));

  assert.deepEqual(
    saved.map(({ role, replaceFrom }) => [role, replaceFrom]),
    [
      ["user", "old"],
      ["assistant", undefined],
    ]
  );
});

test("a stopped answer is kept as far as it came", async () => {
  const { saved, notice } = await run(
    { type: "answer" },
    async function* (signal) {
      yield text;
      stopAnswer("stopped");
      signal.throwIfAborted();
    },
    { chatId: "stopped" }
  );

  assert.equal(saved[0].content, "Hi");
  assert.equal(notice, null);
});

test("what was run is saved without an answer, and in place of one", async () => {
  const command = { id: 1, command: "rm a", reason: "" };

  const { saved } = await run(
    { type: "regenerate", messageId: "old" },
    async function* (signal) {
      yield { type: "commands", step: { ...command, status: "running" } };
      yield {
        type: "commands",
        step: { ...command, id: 2, status: "waiting", approvalId: "secret" },
      };
      stopAnswer("ran");
      signal.throwIfAborted();
    },
    { chatId: "ran" }
  );

  assert.equal(saved[0].content, "");
  assert.equal(saved[0].cutOff, "stopped");
  assert.equal(saved[0].replaceFrom, "old");
  assert.deepEqual(
    saved[0].commands.map(({ status }) => status),
    ["stopped", "failed"]
  );
});

test("a command that never ran is not an answer", async () => {
  const { saved } = await run({ type: "answer" }, async function* (signal) {
    yield {
      type: "commands",
      step: { id: 1, command: "ls", status: "waiting", approvalId: "a" },
    };
    throw new Error("gone");
  });

  assert.deepEqual(saved, []);
});

test("a chat has one answer at a time, and a late watcher sees all", () => {
  const answer = reserveAnswer("busy", { type: "answer" });

  assert.equal(reserveAnswer("busy", { type: "answer" }), null);

  answer.content = "so far";

  const events = [];
  watchAnswer(answer, (event) => events.push(event));

  assert.equal(events[0].type, "start");
  assert.equal(events[0].content, "so far");
});

test("the draft has every step, no approval, and is gone at the end", async () => {
  const answer = reserveAnswer("draft", { type: "answer" });
  const drafts = [];
  const order = [];
  const step = { id: 1, command: "ls", status: "waiting", approvalId: "a" };

  await generate(answer, {
    engine: "model",
    stream: async function* () {
      yield text;
      yield { type: "commands", step };
      await new Promise((resolve) => setTimeout(resolve, 5));
      throw new Error("gone");
    },
    saveDraft: async (draft) => {
      drafts.push(draft);
      order.push("draft");
    },
    save: async (message) => (order.push("save"), { message, chat: {} }),
  });

  assert.equal(drafts[0].content, "Hi");
  assert.deepEqual(drafts[0].commands, [
    { id: 1, command: "ls", status: "waiting" },
  ]);
  // Saving the message removes it.
  assert.equal(order.at(-1), "save");

  const nothing = reserveAnswer("draft", { type: "answer" });
  await generate(nothing, {
    stream: async function* () {
      yield { type: "commands", step };
      throw new Error("gone");
    },
    saveDraft: async (draft) => drafts.push(draft),
    save: async () => assert.fail("nothing to save"),
  });

  assert.equal(drafts.at(-1), null);
});

test("a draft that can't be written does not end the answer", async () => {
  const answer = reserveAnswer("full", { type: "answer" });
  const saved = [];

  await generate(answer, {
    stream: async function* () {
      yield { type: "web", step: { id: 1, kind: "search", status: "done" } };
      yield* whole("stop")();
    },
    saveDraft: async () => {
      throw new Error("too large");
    },
    save: async (message) => (saved.push(message), { message, chat: {} }),
  });

  assert.equal(saved[0].content, "Hi");
});

test("what is kept when the app was stopped in the middle", () => {
  const draft = {
    job: { type: "answer" },
    engine: "model",
    reasoning: "hm",
    content: "so far",
    web: [],
    commands: [],
  };

  const kept = interruptedMessage(draft);

  assert.equal(kept.content, "so far");
  assert.equal(kept.cutOff, "interrupted");

  assert.equal(interruptedMessage({ ...draft, content: "" }), null);

  // It must not replace a complete answer, unless commands ran.
  const again = { ...draft, job: { type: "regenerate", messageId: "old" } };

  assert.equal(interruptedMessage(again), null);

  const ran = interruptedMessage({
    ...again,
    commands: [
      { command: "a", status: "done" },
      { command: "b", status: "running" },
      { command: "c", status: "waiting" },
    ],
  });

  assert.equal(ran.replaceFrom, "old");
  assert.deepEqual(
    ran.commands.map(({ status }) => status),
    ["done", "stopped", "failed"]
  );
});
