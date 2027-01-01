import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { buildMessages } from "../lib/chat/buildMessages.js";
import { matchCommands, readCommand } from "../lib/chat/commands.js";
import { makePicture } from "../lib/images/makePicture.js";
import {
  canMakePictures,
  pictureModel,
  pictureName,
  pictureProblem,
  readImageServer,
  readPictureModels,
  readPictureRequest,
  readShape,
  sizeLike,
} from "../lib/images/pictures.js";

const model = (id, input, output, more) => ({
  id,
  architecture: { input_modalities: input, output_modalities: output },
  ...more,
});

const MODELS = readPictureModels({
  data: [
    model("chat", ["text", "image"], ["text"]),
    model("paint", ["text"], ["image"], { label: "Paint" }),
    model("draw", ["text"], ["image"]),
    model("change", ["text", "image"], ["image"]),
    model("film", ["text"], ["video"]),
    model("words", ["text"], ["image"], { helper: true }),
    { id: "plain" },
  ],
});

const picture = { kind: "image", name: "boat.png", imageId: "1", tokens: 1024 };

test("a message that asks for a picture is found", () => {
  assert.equal(readPictureRequest(" /image a red\nboat "), "a red\nboat");
  assert.equal(readPictureRequest("/IMAGE"), "");
  assert.equal(readPictureRequest("/images of boats"), null);
  assert.equal(readPictureRequest("what does /image do?"), null);
  assert.equal(readPictureRequest(undefined), null);
});

test("the shape is read from the description", () => {
  assert.deepEqual(readShape("a boat, 16:9"), {
    prompt: "a boat",
    size: "1344x768",
  });
  assert.equal(readShape("a boat").size, "1024x1024");
  // A time is not a shape.
  assert.equal(readShape("a clock at 4:30").prompt, "a clock at 4:30");
  assert.equal(readShape("a clock at 14:3").prompt, "a clock at 14:3");

  for (const shape of ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"]) {
    const sides = readShape(`x ${shape}`).size.split("x").map(Number);

    assert.ok(sides.every((side) => side % 16 === 0 && side <= 1536));
  }
});

test("only image models are offered, and by what they can do", () => {
  assert.deepEqual(MODELS, {
    create: [
      { key: "paint", name: "Paint" },
      { key: "draw", name: "draw" },
    ],
    edit: [{ key: "change", name: "change" }],
  });
  assert.equal(canMakePictures(readPictureModels({ data: [{ id: "a" }] })), false);
  assert.equal(canMakePictures(readPictureModels(null)), false);

  assert.equal(pictureModel([], MODELS, ["draw"]).key, "draw");
  assert.equal(pictureModel([], MODELS, ["gone", "change"]).key, "paint");
  assert.equal(pictureModel([picture], MODELS, ["draw"]).key, "change");
});

test("what an image model can't do is explained", () => {
  assert.equal(pictureProblem([], MODELS), null);
  assert.equal(pictureProblem([picture], MODELS), null);
  assert.match(pictureProblem([picture, picture], MODELS), /one image at a time/);
  assert.match(pictureProblem([{ kind: "text" }], MODELS), /can't read text/);
  assert.match(pictureProblem([picture], { ...MODELS, edit: [] }), /changes images/);
  assert.match(pictureProblem([], { create: [], edit: [] }), /no image model/);
});

test("a picture is named after its description", () => {
  assert.equal(pictureName('a "red" boat / sea', "image/png"), "a red boat sea.png");
  assert.equal(pictureName("قایق قرمز", "image/jpeg"), "قایق قرمز.jpg");
  assert.equal(pictureName("???", "image/png"), "picture.png");
});

test("/image is in the menu only with an image model, and is a message", () => {
  assert.deepEqual(matchCommands("/im", true), []);
  assert.equal(matchCommands("/im", false, true)[0].name, "image");
  assert.equal(readCommand("/image a boat"), null);
  assert.equal(readCommand("/image"), null);
});

test("the chat model sees a picture with the next question", () => {
  const messages = [
    { role: "user", content: "Hi" },
    { role: "assistant", content: "Hello" },
    { role: "user", content: "/image a boat" },
    { role: "assistant", content: "", files: [picture] },
    { role: "user", content: "What colour is it?" },
  ];

  const seen = buildMessages({ messages, seesImages: true });

  // The roles must alternate, and only the user may send images.
  assert.deepEqual(
    seen.map(({ role }) => role),
    ["user", "assistant", "user"],
  );
  assert.equal(seen[2].content[0].type, "image_url");
  assert.match(seen[2].content[1].text, /I asked for: a boat.*\n\nWhat colour is it\?$/s);

  const blind = buildMessages({ messages, seesImages: false });

  assert.equal(typeof blind[2].content, "string");
  assert.match(blind[2].content, /You cannot see it/);
});

test("a picture with a text stays next to its text", () => {
  const sent = buildMessages({
    messages: [
      { role: "user", content: "Draw a chart" },
      { role: "assistant", content: "Here it is.", files: [picture] },
      { role: "user", content: "Make it blue", files: [{ ...picture, imageId: "2" }] },
    ],
    seesImages: true,
  });

  assert.equal(sent[1].content, "Here it is.");
  assert.deepEqual(
    sent[2].content.map(({ type }) => type),
    ["image_url", "image_url", "text"],
  );
});

const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d494844520000040000000200080200000000000000",
  "hex",
);

// Runs makePicture against a server with this handler.
async function make(handler, request, signal) {
  const asked = [];
  const server = http.createServer(async (req, res) => {
    const parts = [];

    for await (const part of req) parts.push(part);

    const type = req.headers["content-type"];
    const data = Buffer.concat(parts);

    asked.push({
      url: req.url,
      body: type.startsWith("multipart/")
        ? await new Response(data, { headers: { "Content-Type": type } }).formData()
        : JSON.parse(data),
    });
    handler(res);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  try {
    const events = [];
    const url = `http://127.0.0.1:${server.address().port}`;
    const all = { model: "paint", prompt: "a boat", size: "1024x512", ...request };

    for await (const event of makePicture(all, signal, url)) events.push(event);

    return { events, asked };
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

const sendPicture = (res) =>
  res.end(JSON.stringify({ data: [{ b64_json: PNG.toString("base64") }] }));

test("a picture is made, or changed", async () => {
  const { events, asked } = await make(sendPicture);

  assert.equal(asked[0].url, "/v1/images/generations");
  assert.equal(asked[0].body.size, "1024x512");
  assert.equal(events[0].file.name, "a boat.png");
  assert.equal(events[0].file.tokens, 512);
  assert.match(events[0].file.data, /^data:image\/png;base64,/);
  assert.deepEqual(events[1], { type: "end", reason: "stop" });

  const edit = await make(sendPicture, {
    loadImage: async () => "data:image/jpeg;base64,QUJD",
  });

  assert.equal(edit.asked[0].url, "/v1/images/edits");
  assert.equal(edit.asked[0].body.image, "QUJD");
});

test("why there is no picture is told", async () => {
  await assert.rejects(
    make((res) => {
      res.statusCode = 500;
      res.end('{"error":{"message":"Out of memory"}}');
    }),
    /Out of memory/,
  );
  await assert.rejects(make((res) => res.end("{}")), /sent no picture/);
  await assert.rejects(
    make((res) => res.end('{"data":[{"b64_json":"PHN2Zz4="}]}')),
    /sent no picture/,
  );
  await assert.rejects(
    make(sendPicture, { loadImage: async () => undefined }),
    /no longer exists/,
  );
});

test("Stop ends the request", async () => {
  const controller = new AbortController();

  await assert.rejects(
    make(() => controller.abort(), {}, controller.signal),
    { name: "AbortError" },
  );
});

// As of sd-server, and of other servers that only list names.
const plainList = { data: [{ id: "sd-cpp-local", object: "model" }] };

test("an image server that doesn't tell what its model makes can be used", () => {
  const { models, isPlain } = readImageServer(plainList, {});

  assert.equal(isPlain, true);
  assert.deepEqual(models.create, [{ key: "sd-cpp-local", name: "sd-cpp-local" }]);
  assert.deepEqual(models.edit, []);

  const chosen = readImageServer(plainList, { model: "flux", canEdit: true });

  assert.equal(chosen.models.create[0].key, "flux");
  assert.equal(chosen.models.edit[0].key, "flux");

  // Off, or busy: asking it for a picture tells what is wrong.
  assert.equal(canMakePictures(readImageServer(null, {}).models), true);
});

test("an image server that tells is believed", () => {
  const reply = {
    data: [
      model("paint", ["text"], ["image"]),
      model("draw", ["text"], ["image"]),
      model("change", ["text", "image"], ["image"]),
    ],
  };
  const { models, isPlain } = readImageServer(reply, { model: "draw" });

  assert.equal(isPlain, false);
  assert.deepEqual(models.create.map(({ key }) => key), ["draw"]);
  assert.deepEqual(models.edit.map(({ key }) => key), ["change"]);
});

test("a changed picture keeps its shape", () => {
  assert.equal(sizeLike(1024, 512), "1024x512");
  assert.equal(sizeLike(4000, 3000), "1184x880");
  assert.equal(sizeLike(1000, 20), "1008x256");
});

// The start of a JPEG of 640 x 480, with a part before its size.
const JPEG = Buffer.from(
  "ffd8ffe000044142ffc000110801e0028003012200021101031101",
  "hex",
);

test("a plain server gets an image as a form", async () => {
  const { asked } = await make(sendPicture, {
    isPlain: true,
    loadImage: async () => `data:image/jpeg;base64,${JPEG.toString("base64")}`,
  });
  const { url, body } = asked[0];

  assert.equal(url, "/v1/images/edits");
  assert.equal(body.get("prompt"), "a boat");
  assert.equal(body.get("size"), "640x480");
  assert.equal(body.get("response_format"), "b64_json");
  assert.deepEqual(Buffer.from(await body.get("image").arrayBuffer()), JPEG);

  const created = await make(sendPicture, { isPlain: true, model: "" });

  assert.deepEqual(created.asked[0].body, {
    prompt: "a boat",
    size: "1024x512",
    response_format: "b64_json",
  });
});

test("what is wrong with an image server is told", async () => {
  const answer = (status, body) => (res) => {
    res.statusCode = status;
    res.end(JSON.stringify(body));
  };

  await assert.rejects(
    make(answer(404, { error: { message: "File Not Found" } }), { isPlain: true }),
    /can't make pictures.*File Not Found/,
  );
  await assert.rejects(
    make(answer(404, {}), {
      isPlain: true,
      loadImage: async () => `data:image/jpeg;base64,${JPEG.toString("base64")}`,
    }),
    /can't change images/,
  );
  await assert.rejects(
    make(answer(500, { error: "server_error", message: "out of memory" })),
    /out of memory/,
  );
  await assert.rejects(
    make((res) => res.destroy(), { isPlain: true }),
    /stopped before the picture was done/,
  );
  await assert.rejects(async () => {
    const events = makePicture(
      { model: "a", prompt: "b", size: "16x16", isPlain: true },
      undefined,
      "http://127.0.0.1:9",
    );

    await events.next();
  }, /cannot be reached/);
});
