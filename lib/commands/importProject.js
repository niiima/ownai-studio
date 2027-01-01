import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { readZip } from "../claude/readZip.js";

import { folderName, readPath, readRepositoryLink } from "./projectNames.js";

const MB = 1024 * 1024;

// Of the ZIP itself.
export const MAX_ZIP_SIZE = 200 * MB;

// Of what is in it, without what is left out.
const LIMITS = { files: 20000, size: 1024 * MB, fileSize: 200 * MB };

const DOWNLOAD_TIME = 5 * 60 * 1000;

// Files that are written at the same time.
const WRITERS = 8;

// An error with a message for the person.
export class ImportProblem extends Error {}

const KIND = 0xf000;
const PLAIN_FILE = 0x8000;

// Not every program writes the kind.
const isPlainFile = ({ mode }) => [0, PLAIN_FILE].includes(mode & KIND);

const MAX_REDIRECTS = 3;

/*
 * What to write, as { files: [{ parts, entry }], skipped, top }. Throws
 * when the ZIP is not one that can be trusted to stay in its folder.
 *
 * skipped: names, or the folders that are always left out.
 * top: the one folder that everything was in, which is not made again.
 */
export function planImport(entries, limits = LIMITS) {
  const skipped = new Set();
  const files = [];

  for (const entry of entries) {
    const { parts, isOutside, isLeftOut } = readPath(entry.name);

    if (isOutside) {
      throw new ImportProblem(
        "This ZIP has files that would go outside its folder, so nothing was added.",
      );
    }

    // Folders are made for the files in them.
    if (/[\\/]$/.test(entry.name)) continue;

    if (isLeftOut) skipped.add(isLeftOut);
    // A link can lead anywhere on this computer.
    else if (!parts || !isPlainFile(entry)) skipped.add(entry.name);
    else files.push({ parts, entry });
  }

  if (!files.length) throw new ImportProblem("There are no files to add in this ZIP.");

  const size = files.reduce((total, { entry }) => total + entry.size, 0);

  if (files.length > limits.files) {
    throw new ImportProblem(`This project has more than ${limits.files} files.`);
  }

  if (size > limits.size || files.some(({ entry }) => entry.size > limits.fileSize)) {
    throw new ImportProblem(
      `This project is too large. It can have ${limits.size / MB} MB unpacked, and ${limits.fileSize / MB} MB in one file.`,
    );
  }

  const [top] = files[0].parts;
  const isInOne = files.every(({ parts }) => parts.length > 1 && parts[0] === top);

  return {
    files: isInOne
      ? files.map(({ parts, entry }) => ({ parts: parts.slice(1), entry }))
      : files,
    skipped: [...skipped],
    top: isInOne ? top : null,
  };
}

// A new folder. What is already there is never changed.
async function makeFolder(folder, name) {
  for (let count = 1; count < 1000; count += 1) {
    const dir = count === 1 ? name : `${name}-${count}`;

    try {
      await mkdir(path.join(folder, dir));

      return dir;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
  }

  throw new ImportProblem(`There are too many folders named ${name}.`);
}

/*
 * Server only. Puts the project in a ZIP into a new folder inside folder.
 * Returns { dir, count, skipped }. Nothing stays of one that fails.
 *
 * zip: a Blob. name: for the folder.
 */
export async function importZip({ folder, zip, name, signal, limits }) {
  let entries;

  try {
    entries = await readZip(zip);
  } catch (error) {
    throw new ImportProblem(error.message);
  }

  const { files, skipped, top } = planImport(entries, limits);
  const dir = await makeFolder(folder, folderName(name || top));
  const root = path.join(folder, dir);
  const waiting = files.values();

  let count = 0;

  const write = async () => {
    for (const { parts, entry } of waiting) {
      signal?.throwIfAborted();

      const file = path.join(root, ...parts);

      let bytes;

      try {
        bytes = await entry.readBytes();
      } catch (error) {
        throw new ImportProblem(error.message);
      }

      try {
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, bytes, {
          flag: "wx",
          mode: entry.mode & 0o111 ? 0o755 : 0o644,
        });
        count += 1;
      } catch (error) {
        if (!["EEXIST", "ENOTDIR"].includes(error.code)) throw error;

        // Windows takes README.md and readme.md for the same file.
        skipped.push(entry.name);
      }
    }
  };

  const results = await Promise.allSettled(
    Array.from({ length: WRITERS }, () =>
      write().catch((error) => {
        // The others stop too.
        waiting.return?.();
        throw error;
      }),
    ),
  );

  const failed = results.find(({ status }) => status === "rejected");

  if (failed) {
    await rm(root, { recursive: true, force: true, maxRetries: 3 });

    throw failed.reason.code === "ENOSPC"
      ? new ImportProblem("There is not enough space on the drive.")
      : failed.reason;
  }

  return { dir, count, skipped };
}

// The parts of a stream as a Blob, or null when there is too much.
export async function readAll(stream, limit = MAX_ZIP_SIZE) {
  const chunks = [];
  let size = 0;

  for await (const chunk of stream) {
    size += chunk.length;
    if (size > limit) return null;

    chunks.push(chunk);
  }

  return new Blob(chunks);
}

export const TOO_LARGE = `This ZIP is larger than ${MAX_ZIP_SIZE / MB} MB. Leave out node_modules and try again.`;

// A moved repository redirects. Only GitHub itself may say where to.
async function download(url, signal, load) {
  let address = url;

  for (let count = 0; count <= MAX_REDIRECTS; count += 1) {
    const response = await load(address, { signal, redirect: "manual" });
    const target = response.headers.get("location");

    if (response.status < 300 || response.status > 399 || !target) return response;

    const next = new URL(target, address);

    if (next.origin !== new URL(url).origin) break;

    address = next.href;
  }

  throw new ImportProblem("GitHub sent this link to another address, so nothing was added.");
}

// Server only. The same for a public repository, from its link.
export async function importRepository({ folder, link, signal, load = fetch }) {
  const { name, url, problem } = readRepositoryLink(link);

  if (problem) throw new ImportProblem(problem);

  const limit = AbortSignal.timeout(DOWNLOAD_TIME);
  const either = signal ? AbortSignal.any([signal, limit]) : limit;

  let zip;

  try {
    const response = await download(url, either, load);

    if (response.status === 404) {
      throw new ImportProblem(
        "GitHub has no public repository or branch at this address. Private ones don't work: download the ZIP and add that.",
      );
    }

    if (!response.ok) {
      throw new ImportProblem(`GitHub answered with an error (${response.status}).`);
    }

    zip = await readAll(response.body);
  } catch (error) {
    if (error instanceof ImportProblem) throw error;

    signal?.throwIfAborted();

    throw new ImportProblem(
      "The repository could not be downloaded. Check the internet connection and try again.",
    );
  }

  if (!zip) throw new ImportProblem("This repository is too large to add.");

  return importZip({ folder, zip, name, signal });
}
