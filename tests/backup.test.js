import assert from "node:assert/strict";
import { test } from "node:test";

import { Binary, EJSON } from "bson";

import {
  backupFileName,
  backupLines,
  linesOf,
  parseBackup,
  readBackup,
} from "../lib/backup/backupFile.js";

const isId = (value) => typeof value === "number";

const buildBackup = (data) => ({ app: "llama-chat-studio", version: 1, data });

const data = {
  projects: [{ _id: 1, name: "Trip", icon: "folder", color: "blue" }],
  chats: [
    {
      _id: 2,
      title: "Hi",
      currentEngine: "model",
      messages: [{ role: "user", content: "Hello", unknown: "kept" }],
    },
  ],
  oldMessages: [{ _id: 3, anything: true }],
  models: [{ _id: 4, name: "Mine", key: "m", url: "" }],
};

const images = [{ _id: 5, chatId: 2, type: "image/png", data: new Binary(Buffer.from("x")) }];

async function textOf(parts) {
  let text = "";
  for await (const part of backupLines(parts, (one) => EJSON.stringify(one))) {
    text += part;
  }
  return text;
}

// In small pieces, as a request brings them.
const parse = (text, size = 7, maxSize = Infinity) => {
  const bytes = Buffer.from(text);
  const chunks = [];
  for (let at = 0; at < bytes.length; at += size) {
    chunks.push(bytes.subarray(at, at + size));
  }
  return parseBackup(linesOf(chunks, maxSize), (line) => EJSON.parse(line));
};

test("what is backed up can be read again, unknown fields included", async () => {
  const all = {
    ...data,
    images,
    chats: [
      {
        ...data.chats[0],
        messages: [{ role: "user", content: 'سلام\n]\n}}\n"data":{', unknown: "kept" }],
      },
    ],
  };
  const text = await textOf(Object.entries(all));

  // Any program can read it as JSON.
  assert.equal(JSON.parse(text).data.chats.length, 1);

  assert.deepEqual(readBackup(await parse(text), isId), { data: all });
});

test("backups from before images were apart, in one line, can still be read", async () => {
  const old = { app: "llama-chat-studio", version: 1, data };

  for (const text of [JSON.stringify(old), JSON.stringify(old, null, 2)]) {
    assert.deepEqual(readBackup(await parse(text), isId), {
      data: { ...data, images: [] },
    });
  }
});

test("a backup that ends too early or is too large is refused", async () => {
  const text = await textOf(Object.entries(data));

  for (const end of [text.length - 4, text.length >> 1, 20]) {
    await assert.rejects(parse(text.slice(0, end)));
  }

  await assert.rejects(parse(`${text}more`));
  await assert.rejects(parse(text, 7, 50), { status: 413 });
});

test("an image in a backup must be an image", () => {
  const [image] = images;

  for (const bad of [{ ...image, type: "text/html" }, { ...image, data: "x" }]) {
    assert.match(readBackup(buildBackup({ images: [bad] }), isId).problem, /damaged/);
  }
});

test("backups made under the app's first name can still be read", () => {
  const file = { app: "llama-chat-studio", version: 1, data };

  assert.deepEqual(readBackup(file, isId), { data: { ...data, images: [] } });
});

test("a missing part is empty", () => {
  const result = readBackup(buildBackup({ chats: data.chats }), isId);

  assert.deepEqual(result.data.projects, []);
  assert.deepEqual(result.data.oldMessages, []);
});

test("other files and newer backups are refused", () => {
  const { problem } = readBackup({ app: "other", data: {} }, isId);
  assert.match(problem, /not an OwnAI Studio backup/);

  for (const file of [null, [], "text"]) {
    assert.ok(readBackup(file, isId).problem);
  }

  assert.match(
    readBackup({ ...buildBackup(data), version: 999 }, isId).problem,
    /newer version/
  );
});

test("one damaged document refuses the whole backup", () => {
  const [chat] = data.chats;

  const damaged = [
    { ...chat, _id: "no id" },
    { ...chat, messages: undefined },
    { ...chat, messages: [{ content: "no role" }] },
    { ...chat, messages: [{ role: "user", content: 5 }] },
  ];

  for (const bad of damaged) {
    const result = readBackup(buildBackup({ chats: [chat, bad] }), isId);

    assert.match(result.problem, /damaged/);
    assert.equal(result.data, undefined);
  }
});

test("the file name has the local date and time", () => {
  assert.equal(
    backupFileName(new Date(2026, 0, 2, 3, 4, 5)),
    "ownai-backup-2026-01-02-030405.json"
  );
});
