import http from "node:http";
import https from "node:https";

import { imageTokens, pictureName, sizeLike } from "./pictures.js";

// A picture of 1536 × 1536 as PNG is about 7 MB.
const MAX_REPLY = 64 * 1024 * 1024;

// The errors of a server that is off, or that is not there.
const NOT_REACHED = new Set([
  "ECONNREFUSED",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
]);

/*
 * Posts { type, data } and returns { status, text }. Not with fetch: that gives up
 * after five minutes without an answer, and the server may first have to
 * finish other answers, load the image model and draw.
 */
function post(url, { type, data }, signal) {
  return new Promise((resolve, reject) => {
    const { request } = url.startsWith("https:") ? https : http;

    const req = request(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": type,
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

const json = (fields) => ({
  type: "application/json",
  data: Buffer.from(JSON.stringify(fields)),
});

// As a form with files, which is how the OpenAI API takes an image.
async function form(fields, { type, data }) {
  const all = new FormData();

  for (const [name, value] of Object.entries(fields)) all.append(name, value);

  all.append(
    "image",
    new Blob([data], { type }),
    type === "image/png" ? "image.png" : "image.jpg",
  );

  const response = new Response(all);

  return {
    type: response.headers.get("Content-Type"),
    data: Buffer.from(await response.arrayBuffer()),
  };
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// { width, height } of a JPEG, or {} when they are not found.
function jpegSize(data) {
  let at = 2;

  while (at + 9 < data.length && data[at] === 0xff) {
    const marker = data[at + 1];

    // The start of a frame. C4, C8 and CC are other things.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return {
        width: data.readUInt16BE(at + 7),
        height: data.readUInt16BE(at + 5),
      };
    }

    at += 2 + data.readUInt16BE(at + 2);
  }

  return {};
}

// { type, width, height } of a PNG or JPEG, or null for anything else.
function readImage(data) {
  if (data.length > 24 && data.subarray(0, 8).equals(PNG)) {
    return {
      type: "image/png",
      width: data.readUInt32BE(16),
      height: data.readUInt32BE(20),
    };
  }

  return data[0] === 0xff && data[1] === 0xd8
    ? { type: "image/jpeg", ...jpegSize(data) }
    : null;
}

function readReply({ status, text }, { isEdit, isPlain }) {
  let reply = null;

  try {
    reply = JSON.parse(text);
  } catch {
    // Told below.
  }

  if (status !== 200) {
    // Some send { error: "server_error", message: "what happened" }.
    const message = reply?.error?.message || reply?.message || reply?.error;

    // "Not Found" alone would not help the person.
    if (isPlain && (status === 404 || status === 405)) {
      const reason =
        typeof message === "string" && message
          ? ` It says: ${message.slice(0, 300)}`
          : "";

      throw new Error(
        (isEdit
          ? "The image server can't change images."
          : "The image server can't make pictures. Its address in Settings may be that of another program.") +
          reason,
      );
    }

    throw new Error(
      typeof message === "string" && message
        ? message.slice(0, 500)
        : `The image server answered with status ${status}.`,
    );
  }

  const data = Buffer.from(String(reply?.data?.[0]?.b64_json ?? ""), "base64");
  const image = readImage(data);

  if (!image) throw new Error("The image server sent no picture.");

  return { ...image, data };
}

/*
 * A server that tells what its models make gets what it always got. The
 * others need the form, and some send an address instead of the picture
 * without response_format.
 */
async function requestBody({ model, prompt, size, source, isPlain }) {
  const image = source?.slice(source.indexOf(",") + 1);

  if (!isPlain) {
    return json(source ? { model, prompt, image } : { model, prompt, size });
  }

  const fields = {
    ...(model && { model }),
    prompt,
    size,
    response_format: "b64_json",
  };

  if (!source) return json(fields);

  const data = Buffer.from(image, "base64");
  const read = readImage(data);

  if (!read) throw new Error("The image server takes only PNG and JPEG images.");

  return form(
    { ...fields, size: read.width ? sizeLike(read.width, read.height) : size },
    { type: read.type, data },
  );
}

/*
 * Server only. Makes a picture, as a stream for generate() in
 * lib/llama/answers.js: one "file" event, then the end.
 *
 * request: { model, prompt, size, loadImage, isPlain }. loadImage resolves
 * to the data URL of the image to change. Without it, a new picture is
 * made. isPlain: see readImageServer.
 */
export async function* makePicture(
  { model, prompt, size, loadImage, isPlain },
  signal,
  serverUrl,
) {
  const source = loadImage ? await loadImage() : null;

  if (loadImage && !source) throw new Error("The image no longer exists.");

  const body = await requestBody({ model, prompt, size, source, isPlain });

  const { type, data, width, height } = readReply(
    await post(
      `${serverUrl}/v1/images/${source ? "edits" : "generations"}`,
      body,
      signal,
    ).catch((error) => {
      if (signal?.aborted) throw error;

      // Of a name with several addresses, the code is that of the last.
      if (NOT_REACHED.has(error.code)) {
        throw new Error(
          "The image server cannot be reached. Check that it is running.",
          { cause: error },
        );
      }

      // It crashes, for example, when the graphics card has no room.
      if (error.code === "ECONNRESET") {
        throw new Error(
          "The image server stopped before the picture was done. Its own window may say why.",
          { cause: error },
        );
      }

      throw error;
    }),
    { isEdit: Boolean(source), isPlain },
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
