import assert from "node:assert/strict";
import { test } from "node:test";

import { buildMessages } from "../lib/chat/buildMessages.js";
import {
  fillImages,
  fromDataUrl,
  imageSource,
  toDataUrl,
} from "../lib/images/imageData.js";

const PNG = "data:image/png;base64,AAAA";

test("a data URL can be taken apart and put together", () => {
  assert.equal(toDataUrl(fromDataUrl(PNG)), PNG);

  for (const url of ["https://example.com/a.png", "data:image/svg+xml;base64,AAAA"]) {
    assert.equal(fromDataUrl(url), null);
  }
});

test("the browser shows old and new images", () => {
  assert.equal(imageSource({ data: PNG }), PNG);
  assert.equal(imageSource({ imageId: "1" }), "/api/images/1");
  assert.equal(imageSource({ text: "no image" }), null);
});

const message = (imageId) => ({
  role: "user",
  content: "Look",
  files: [{ kind: "image", name: "a.png", tokens: 400, imageId }],
});

test("only the images of messages that fit are loaded", async () => {
  const build = buildMessages({
    messages: [
      message("old"),
      { role: "assistant", content: "I see" },
      message("new"),
      { role: "assistant", content: "Yes" },
      message("gone"),
    ],
    maxContext: 1800,
    maxReply: 300,
    seesImages: true,
  });

  let asked;

  const filled = await fillImages(build, async (ids) => {
    asked = ids;
    return new Map([["new", PNG]]);
  });

  assert.deepEqual(asked, ["new", "gone"]);

  const text = JSON.stringify(filled);

  assert.ok(text.includes(PNG));
  assert.match(text, /no longer exists/);
  assert.doesNotMatch(text, /saved-image:/);
});

test("nothing is loaded for a model that cannot see", async () => {
  const messages = buildMessages({
    messages: [message("1")],
    maxContext: 4000,
    maxReply: 300,
    seesImages: false,
  });

  assert.equal(await fillImages(messages, assert.fail), messages);
});
