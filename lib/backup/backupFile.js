import { IMAGE_TYPES } from "../images/imageData.js";

// The app's first name. Backups are recognized by it, so it stays.
const APP = "llama-chat-studio";

// Raise it when older versions of the app cannot read the file.
// 2: images are apart from the chats.
const VERSION = 2;

export const DAMAGED = "This backup is damaged. Nothing was restored.";

/*
 * The kinds of documents in a backup, in the order they are restored.
 * Images come before their chats: when restoring fails halfway, a chat
 * that is there has its images.
 */
export const BACKUP_PARTS = [
  "projects",
  "images",
  "chats",
  "oldMessages",
  "models",
];

const isObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const isText = (value) => value == null || typeof value === "string";

const isChat = ({ title, currentEngine, messages }) =>
  isText(title) &&
  isText(currentEngine) &&
  Array.isArray(messages) &&
  messages.every(
    (message) =>
      isObject(message) &&
      typeof message.role === "string" &&
      isText(message.content) &&
      (message.files == null || Array.isArray(message.files)) &&
      (message.web == null || Array.isArray(message.web)) &&
      (message.commands == null || Array.isArray(message.commands)) &&
      isText(message.reasoning) &&
      (message.summary == null || isText(message.summary.content))
  );

const isProject = ({ name, icon, color, instructions }) =>
  typeof name === "string" &&
  typeof icon === "string" &&
  typeof color === "string" &&
  isText(instructions);

const isModel = ({ name, key, url }) =>
  typeof name === "string" && typeof key === "string" && isText(url);

const isImage = ({ type, data }) =>
  IMAGE_TYPES.includes(type) && data?._bsontype === "Binary";

const CHECKS = {
  chats: isChat,
  projects: isProject,
  models: isModel,
  images: isImage,
};

export function backupFileName(date = new Date()) {
  const [year, month, day, hour, minute, second] = [
    date.getFullYear(),
    date.getMonth() + 1,
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
  ].map((part) => String(part).padStart(2, "0"));

  return `ownai-backup-${year}-${month}-${day}-${hour}${minute}${second}.json`;
}

/*
 * A backup as JSON, in lines. Each document has a line of its own, so that
 * a backup can be larger than the longest text of JavaScript, which is
 * about 500 MB.
 *
 * parts: [name, documents] for each of BACKUP_PARTS. documents can be
 * anything that "for await" takes, and stringify must write one line.
 */
export async function* backupLines(parts, stringify = JSON.stringify) {
  const head = JSON.stringify({
    app: APP,
    version: VERSION,
    createdAt: new Date().toISOString(),
    data: {},
  });

  yield `${head.slice(0, -2)}\n`;

  for (const [index, [name, documents]] of parts.entries()) {
    yield `${index ? "," : ""}"${name}":[\n`;

    let isFirst = true;

    for await (const document of documents) {
      yield `${isFirst ? "" : ","}${stringify(document)}\n`;
      isFirst = false;
    }

    yield "]\n";
  }

  yield "}}\n";
}

const HEAD = /^\{"app":.*"data":\{$/;
const PART = /^,?"(\w+)":\[$/;

/*
 * Reads what backupLines wrote, or a backup of an older version, which is
 * one line. Throws when it is not JSON or its end is missing.
 */
export async function parseBackup(lines, parse = JSON.parse) {
  let backup = null;
  let part = null;
  let isComplete = false;

  // A file that is not in lines of ours.
  const other = [];

  for await (const raw of lines) {
    const line = raw.trim();

    if (!backup && !other.length && HEAD.test(line)) {
      backup = parse(`${line}}}`);
    } else if (!backup) {
      other.push(line);
    } else if (!line) {
      continue;
    } else if (isComplete) {
      throw new Error("There is something after the end");
    } else if (part) {
      if (line === "]") part = null;
      else part.push(parse(line.replace(/^,/, "")));
    } else if (line === "}}") {
      isComplete = true;
    } else {
      const [, name] = PART.exec(line) || [];

      if (!name) throw new Error("This line does not belong here");

      part = [];
      // Not a plain assignment, so that no name is special.
      Object.defineProperty(backup.data, name, { value: part, enumerable: true });
    }
  }

  if (!backup) return parse(other.join("\n"));
  if (!isComplete) throw new Error("The end is missing");

  return backup;
}

// Splits the chunks of a file into lines. Throws when it is too large.
export async function* linesOf(chunks, maxSize) {
  let size = 0;
  let rest = [];

  for await (const chunk of chunks) {
    let start = 0;

    size += chunk.length;

    if (size > maxSize) {
      throw Object.assign(new Error("This backup is too large."), { status: 413 });
    }

    for (let end; (end = chunk.indexOf(10, start)) !== -1; start = end + 1) {
      yield Buffer.concat([...rest, chunk.subarray(start, end)]).toString("utf8");
      rest = [];
    }

    rest.push(chunk.subarray(start));
  }

  yield Buffer.concat(rest).toString("utf8");
}

/*
 * Checks a backup before anything is restored from it. isId tells
 * whether a value is a database id. Returns { data } or { problem }.
 */
export function readBackup(backup, isId) {
  if (!isObject(backup) || backup.app !== APP || !isObject(backup.data)) {
    return { problem: "This file is not an OwnAI Studio backup." };
  }

  if (!Number.isInteger(backup.version) || backup.version > VERSION) {
    return {
      problem: "This backup was made by a newer version of the app.",
    };
  }

  const data = {};

  for (const part of BACKUP_PARTS) {
    const documents = backup.data[part] ?? [];

    const isValid =
      Array.isArray(documents) &&
      documents.every(
        (document) =>
          isObject(document) &&
          isId(document._id) &&
          (CHECKS[part]?.(document) ?? true)
      );

    if (!isValid) {
      return { problem: DAMAGED };
    }

    data[part] = documents;
  }

  return { data };
}
