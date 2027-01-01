import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import path from "node:path";

import { WORKDIR } from "./docker.js";

const MAX_SIZE = 20 * 1024 * 1024;

// Larger ones are made smaller first.
const MAX_SIDE = 1280;
const MAX_DIRECT_SIZE = 2 * 1024 * 1024;

// The others that a browser can show.
const OTHER_TYPES = {
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
};

const NOT_A_PICTURE =
  "This is not a picture that can be shown. Use PNG, JPEG, SVG, WebP or GIF.";

/*
 * A path from the model as one inside the folder, with "/", or null.
 * "" is the folder itself.
 */
export function pathInFolder(text) {
  const clean = path.posix.normalize(text.trim().replace(/\\/g, "/"));

  const inside = clean.startsWith("/")
    ? path.posix.relative(WORKDIR, clean)
    : clean;

  const parts = inside.split("/").filter((part) => part && part !== ".");

  // ":" is a drive or a hidden part of a file on Windows.
  return parts.includes("..") || /[:\0]/.test(inside) ? null : parts.join("/");
}

// { width, height } of a PNG or JPEG, or null.
export function readSize(data) {
  if (data.length > 24 && data.readUInt32BE(0) === 0x89504e47) {
    return {
      type: "image/png",
      width: data.readUInt32BE(16),
      height: data.readUInt32BE(20),
    };
  }

  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) return null;

  // A JPEG is a list of parts, each with its length.
  for (let at = 2; at + 9 < data.length && data[at] === 0xff; ) {
    const marker = data[at + 1];

    const isFrame =
      marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

    if (isFrame) {
      return {
        type: "image/jpeg",
        width: data.readUInt16BE(at + 7),
        height: data.readUInt16BE(at + 5),
      };
    }

    at += 2 + data.readUInt16BE(at + 2);
  }

  return null;
}

const samePath = (a, b) =>
  process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;

/*
 * The content of a file in the folder, or null. Commands can put links
 * there that lead out of it, also while this runs. So it is checked that
 * the opened file is the one at this path, without a link on the way.
 */
async function readInside(folder, inside) {
  const root = await realpath(folder);
  const full = path.join(root, ...inside.split("/"));

  // Opening something else, such as a pipe, could wait forever.
  if (!(await lstat(full)).isFile()) return null;

  const file = await open(
    full,
    constants.O_RDONLY |
      (constants.O_NOFOLLOW ?? 0) |
      (constants.O_NONBLOCK ?? 0),
  );

  try {
    const opened = await file.stat({ bigint: true });

    if (!samePath(await realpath(full), full)) return null;

    const there = await lstat(full, { bigint: true });

    if (!opened.isFile() || opened.ino !== there.ino || opened.dev !== there.dev) {
      return null;
    }

    if (opened.size > MAX_SIZE) return { isTooLarge: true };

    return { data: await file.readFile() };
  } finally {
    await file.close();
  }
}

/*
 * Server only. A picture in the folder for commands: { file }, in the form
 * of lib/files/fileRules.js, or { problem }.
 *
 * convert(data, type, maxSide, signal) makes { data, width, height } of it,
 * a JPEG, see photograph.js.
 */
export async function readPicture(folder, text, convert, signal) {
  const inside = pathInFolder(text);

  if (!inside) return { problem: `Only files in ${WORKDIR} can be shown.` };

  const found = await readInside(folder, inside).catch(() => null);

  if (!found) return { problem: "There is no such file." };
  if (found.isTooLarge) return { problem: "This file is larger than 20 MB." };

  const { data } = found;
  const size = readSize(data);
  const type = size?.type ?? OTHER_TYPES[path.extname(inside).toLowerCase()];

  if (!type) return { problem: NOT_A_PICTURE };

  const isSmall =
    size &&
    size.width > 0 &&
    size.height > 0 &&
    Math.max(size.width, size.height) <= MAX_SIDE &&
    data.length <= MAX_DIRECT_SIZE;

  const picture = isSmall
    ? { ...size, data }
    : await convert(data, type, MAX_SIDE, signal);

  return picture
    ? { file: toFile(path.posix.basename(inside), { type, ...picture }) }
    : { problem: NOT_A_PICTURE };
}

// A picture in the form of lib/files/fileRules.js.
export const toFile = (name, { type, data, width, height }) => ({
  kind: "image",
  name: name.slice(0, 200),
  data: `data:${type};base64,${data.toString("base64")}`,
  // As in lib/files/shrinkImage.js.
  tokens: Math.ceil((width * height) / 1024),
});
