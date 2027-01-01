import http from "node:http";
import https from "node:https";

import { imageTokens, pictureName } from "./pictures.js";

// A picture of 1536 × 1536 as PNG is about 7 MB.
const MAX_REPLY = 64 * 1024 * 1024;

/*
 * Posts JSON and returns { status, text }. Not with fetch: that gives up
 * after five minutes without an answer, and the server may first have to
 * finish other answers, load the image model and draw.
 */
function post(url, body, signal) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body));
    const { request } = url.startsWith("https:") ? https : http;

    const req = request(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": data.length,
        },
        signal,
      },
      (res) => {
        const parts = [];
        let size = 0;

        res.on("data", (part) => {
          size += part.length;

          if (size > MAX_REPLY) {
            res.destroy(new Error("The picture is too large."));
            return;
          }

          parts.push(part);
        });
        res.on("end", () =>
          resolve({ status: res.statusCode, text: Buffer.concat(parts).toString() }),
        );
        res.on("error", reject);
      },
    );

    req.on("error", reject);
    req.end(data);
  });
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// { type, width, height } of a PNG or JPEG. Sizes only of a PNG.
function readImage(data) {
  if (data.length > 24 && data.subarray(0, 8).equals(PNG)) {
    return {
      type: "image/png",
      width: data.readUInt32BE(16),
      height: data.readUInt32BE(20),
    };
  }

  return data[0] === 0xff && data[1] === 0xd8 ? { type: "image/jpeg" } : null;
}

function readReply({ status, text }) {
  let reply = null;

  try {
    reply = JSON.parse(text);
  } catch {
    // Told below.
  }

  if (status !== 200) {
    const message = reply?.error?.message || reply?.error;

    throw new Error(
      typeof message === "string" && message
        ? message.slice(0, 500)
        : `The model server answered with status ${status}.`,
    );
  }

  const data = Buffer.from(String(reply?.data?.[0]?.b64_json ?? ""), "base64");
  const image = readImage(data);

  if (!image) throw new Error("The model server sent no picture.");

  return { ...image, data };
}

/*
 * Server only. Makes a picture, as a stream for generate() in
 * lib/llama/answers.js: one "file" event, then the end.
 *
 * request: { model, prompt, size, loadImage }. loadImage resolves to the
 * data URL of the image to change. Without it, a new picture is made.
 */
export async function* makePicture(
  { model, prompt, size, loadImage },
  signal,
  serverUrl,
) {
  const source = loadImage ? await loadImage() : null;

  if (loadImage && !source) throw new Error("The image no longer exists.");

  const { type, data, width, height } = readReply(
    await (source
      ? post(
          `${serverUrl}/v1/images/edits`,
          { model, prompt, image: source.slice(source.indexOf(",") + 1) },
          signal,
        )
      : post(`${serverUrl}/v1/images/generations`, { model, prompt, size }, signal)
    ).catch((error) => {
      if (signal?.aborted || error.code !== "ECONNREFUSED") throw error;

      throw new Error("The model server cannot be reached.", { cause: error });
    }),
  );

  const [askedWidth, askedHeight] = size.split("x").map(Number);

  yield {
    type: "file",
    file: {
      kind: "image",
      name: pictureName(prompt, type),
      data: `data:${type};base64,${data.toString("base64")}`,
      tokens: imageTokens(width || askedWidth, height || askedHeight),
    },
  };

  yield { type: "end", reason: "stop" };
}
