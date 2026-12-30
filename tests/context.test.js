import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { matchCommands, readCommand } from "../lib/chat/commands.js";
import {
  contextUse,
  countTokens,
  percentUsed,
} from "../lib/chat/contextUse.js";
import { reserveAnswer, stopAnswer, watchAnswer } from "../lib/llama/answers.js";
import { compact, summarize, takePart } from "../lib/llama/compact.js";

mock.method(console, "error", () => {});

const words = (count) => "word ".repeat(count).trim();

const chat = (...texts) =>
  texts.map((content, index) => ({
    _id: String(index),
    role: index % 2 ? "assistant" : "user",
    content,
  }));

test("a short chat uses a little of the context", () => {
  const use = contextUse({
    messages: chat("Hi", "Hello"),
    system: "Be brief.",
    maxContext: 8192,
    maxReply: 2048,
  });

  assert.equal(use.leftOut, 0);
  assert.equal(use.firstRead, undefined);
  assert.equal(use.room, 8192 - 2048 - 256);
  assert.ok(percentUsed(use) < 2);
  assert.ok(percentUsed(use, 3000) > 45);
});

test("a full context names the first message that is still read", () => {
  const use = contextUse({
    messages: chat(words(3000), "old", words(1500), "answer"),
    maxContext: 4096,
    maxReply: 1024,
  });

  assert.equal(use.leftOut, 2);
  assert.equal(use.firstRead, "2");
  assert.equal(percentUsed(use), 100);
});

test("the web tools take room from the messages", () => {
  const size = { messages: chat("Hi"), maxContext: 16000, maxReply: 2048 };
  const plain = contextUse(size);
  const web = contextUse({ ...size, webAccess: true });

  assert.equal(web.room, plain.room);
  assert.equal(web.instructions - plain.instructions, 600);
});

test("commands are found by their first letters", () => {
  const names = (text) => matchCommands(text).map(({ name }) => name);

  assert.deepEqual(names("/"), ["compact", "new", "web"]);
  assert.deepEqual(names("/Co"), ["compact"]);
  assert.deepEqual(names("/compact "), []);
  assert.deepEqual(names("hello /"), []);
});

test("only commands are taken for commands", () => {
  assert.deepEqual(readCommand("/compact"), { name: "compact", argument: "" });
  assert.deepEqual(readCommand("/compact قیمت‌ها را نگه دار\n"), {
    name: "compact",
    argument: "قیمت‌ها را نگه دار",
  });
  assert.equal(readCommand("/etc/hosts is a file"), null);
  assert.equal(readCommand("/new ideas for a garden"), null);
  assert.equal(readCommand("say /compact"), null);
});

test("a text that is too long is split without losing any of it", () => {
  const texts = ["short", words(900), "end"];
  const parts = [];

  for (let rest = texts; rest.length; ) {
    const next = takePart(rest, 300);

    parts.push(...next.part);
    rest = next.rest;
  }

  assert.equal(parts.join(""), texts.join(""));
});

// A model with this context that answers with the number of the request.
function model(contextSize = Infinity) {
  const asked = [];

  return {
    asked,
    async *stream({ messages, max_tokens }) {
      const text = messages[0].content;
      const promptTokens = Math.ceil(text.length / 4);

      asked.push({ text, max_tokens });

      if (promptTokens > contextSize) {
        throw Object.assign(new Error("refused"), {
          contextSize,
          promptTokens,
        });
      }

      yield { type: "reasoning", content: "hm" };
      yield { type: "content", content: `Summary ${asked.length}` };
      yield { type: "end", reason: "stop" };
    },
  };
}

test("a short chat is summarized at once, with what to keep", async () => {
  const { asked, stream } = model();

  const summary = await summarize(
    { messages: chat("Hi", "Hello"), maxContext: 8192, focus: "the names" },
    undefined,
    "",
    stream,
  );

  assert.equal(summary, "Summary 1");
  assert.match(asked[0].text, /the names[\s\S]*User:\nHi[\s\S]*Assistant:\nHello/);
});

test("a long chat takes several requests, each with the summary so far", async () => {
  const { asked, stream } = model();

  await summarize(
    { messages: chat(words(2500), words(2500), "last"), maxContext: 5000 },
    undefined,
    "",
    stream,
  );

  assert.ok(asked.length > 1);
  assert.match(asked[1].text, /Summary 1/);
  assert.match(asked.at(-1).text, /last/);
});

test("the tags of the question are not kept in the summary", async () => {
  const summaryOf = (content) =>
    summarize(
      { messages: chat("Hi", "Hello"), maxContext: 8192 },
      undefined,
      "",
      async function* () {
        yield { type: "content", content };
      },
    );

  assert.equal(
    await summaryOf(
      "<summary_so_far>\n**Costs**\n* Rent: 1,850\n</summary_so_far>\n\n<conversation>\n**Open**\n* Use <b>\n</conversation>",
    ),
    "**Costs**\n* Rent: 1,850\n\n**Open**\n* Use <b>",
  );

  await assert.rejects(
    summaryOf("<summary_so_far>\n</summary_so_far>"),
    /no summary/,
  );
});

// The sizes are what the tokenizer of Gemma 4 counts.
test("numbers and code are not counted too low", () => {
  const samples = [
    [99, "Invoice 20391: 14 wheels at 129.50, total 1813.00\nOrder 7741205, 2026-03-14, 09:45, room 212\nBudget 2027: 74300 + 12800 - 6150 = 80950"],
    [129, "import json\nfrom pathlib import Path\n\ndef load_orders(path: Path) -> list[dict]:\n    \"\"\"Read orders and skip the empty lines.\"\"\"\n    orders = []\n    for line in path.read_text(encoding=\"utf-8\").splitlines():\n        if not line.strip():\n            continue\n        order = json.loads(line)\n        order[\"total\"] = round(order[\"price\"] * order[\"count\"], 2)\n        orders.append(order)\n    return sorted(orders, key=lambda item: item[\"total\"], reverse=True)\n"],
    [19, "Our small workshop repairs old bicycles. Bring yours in winter, because the shop is quiet then."],
  ];

  for (const [size, text] of samples) {
    const share = countTokens(text) / size;

    assert.ok(share > 0.9 && share < 1.15, `${share} of ${text}`);
  }
});

test("only what follows the last summary is read again", async () => {
  const { asked, stream } = model();
  const messages = chat("first", "second", "third", "fourth");

  messages[1].summary = { content: "They counted." };

  await summarize({ messages, maxContext: 8192 }, undefined, "", stream);

  assert.match(asked[0].text, /They counted\.[\s\S]*third/);
  assert.doesNotMatch(asked[0].text, /first/);
});

test("a smaller context of the server is found and used", async () => {
  const { asked, stream } = model(4000);
  const sizes = [];

  await summarize(
    {
      messages: chat(words(9000), "ok"),
      maxContext: 256000,
      onContext: (size) => sizes.push(size),
    },
    undefined,
    "",
    stream,
  );

  assert.deepEqual(sizes, [4000]);
  assert.ok(asked.length > 2);
});

async function runCompact(stream, chatId) {
  const answer = reserveAnswer(chatId, { type: "compact", messageId: "1" });
  const events = [];
  const saved = [];

  watchAnswer(answer, (event) => events.push(event));

  await compact(answer, {
    request: { messages: chat("Hi", "Hello"), maxContext: 8192 },
    stream,
    save: async (content) => saved.push(content),
  });

  return { events, saved, notice: events.at(-1).notice };
}

test("a summary is saved, and a page that joins knows what it is", async () => {
  const { events, saved, notice } = await runCompact(model().stream, "c1");

  assert.equal(events[0].job.type, "compact");
  assert.deepEqual(saved, ["Summary 1"]);
  assert.equal(notice, null);
});

test("nothing is saved after Stop or without a summary", async () => {
  const stopped = await runCompact(async function* () {
    yield { type: "content", content: "Half" };
    stopAnswer("c2");
  }, "c2");

  assert.deepEqual(stopped.saved, []);
  assert.match(stopped.notice.text, /Stopped/);

  const empty = await runCompact(async function* () {}, "c3");

  assert.deepEqual(empty.saved, []);
  assert.match(empty.notice.text, /no summary/);
});
