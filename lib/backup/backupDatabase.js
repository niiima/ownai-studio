import mongoose from "mongoose";

import ChatSession from "../../models/ChatSession.js";
import Image from "../../models/Image.js";
import LlamaModel from "../../models/LlamaModel.js";
import Project from "../../models/Project.js";

import {
  BACKUP_PARTS,
  DAMAGED,
  backupLines,
  parseBackup,
  readBackup,
} from "./backupFile.js";

/*
 * Keeps the types that JSON does not have, such as ids and dates.
 * Documents are copied as they are stored, without the schemas, so
 * that fields the schemas do not know are not lost.
 */
const { EJSON } = mongoose.mongo.BSON;

const collectionOf = (part) =>
  mongoose.connection.db.collection(
    {
      projects: Project.collection.name,
      images: Image.collection.name,
      chats: ChatSession.collection.name,
      // From the first versions of the app. Not shown any more.
      oldMessages: "chatmessages",
      models: LlamaModel.collection.name,
    }[part]
  );

/*
 * Projects, chats and their images are private, so a backup has only those of the user.
 * What belongs to nobody is for admins: others may not add models, which
 * can have any server address.
 */
const OWNED = ["projects", "images", "chats"];

const partsOf = (user) => (user.role === "admin" ? BACKUP_PARTS : OWNED);

// These need an open database connection.

// Returns { chats, lines }: how many chats there are, and the file.
export async function createBackup(user) {
  const filterOf = (part) => (OWNED.includes(part) ? { owner: user._id } : {});

  return {
    chats: await collectionOf("chats").countDocuments(filterOf("chats")),

    lines: backupLines(
      partsOf(user).map((part) => [part, collectionOf(part).find(filterOf(part))]),
      (document) => EJSON.stringify(document),
    ),
  };
}

const idsIn = (documents) => documents.map(({ _id }) => _id);

// The ids, as text, of those documents that are in the database.
async function findExisting(part, documents) {
  const existing = await collectionOf(part)
    .find({ _id: { $in: idsIn(documents) } }, { projection: { _id: 1 } })
    .toArray();

  return new Set(existing.map(({ _id }) => String(_id)));
}

// A project with the same id can belong to someone else here.
async function leaveForeignProjects(chats, user) {
  const foreign = await collectionOf("projects")
    .find({ owner: { $ne: user._id } }, { projection: { _id: 1 } })
    .toArray();

  const ids = new Set(foreign.map(({ _id }) => String(_id)));

  chats.forEach((chat) => {
    if (ids.has(String(chat.projectId))) chat.projectId = null;
  });
}

/*
 * Adds what is missing. Nothing in the database is changed or deleted,
 * so it is safe to run again after a failure. What is added belongs to
 * the user who restores it, also when it was someone else's before.
 *
 * lines: of the file, see linesOf.
 *
 * Returns { problem }, or { added, kept } with a count for each part.
 */
export async function restoreBackup(lines, user) {
  let backup;

  try {
    backup = await parseBackup(lines, (text) => EJSON.parse(text));
  } catch (error) {
    if (error.status) throw error;

    return { problem: DAMAGED };
  }

  const { data, problem } = readBackup(
    backup,
    (value) => value instanceof mongoose.Types.ObjectId
  );

  if (problem) return { problem };

  // A chat that is there keeps the images it has now.
  const chatsHere = await findExisting("chats", data.chats);
  const newChats = new Set(
    idsIn(data.chats)
      .map(String)
      .filter((id) => !chatsHere.has(id)),
  );

  data.images = data.images.filter(({ chatId }) => newChats.has(String(chatId)));

  const added = {};
  const kept = {};

  for (const part of partsOf(user)) {
    const collection = collectionOf(part);

    const documents = new Map(
      data[part].map((document) => [String(document._id), document])
    );

    const total = documents.size;

    const existing = await findExisting(part, [...documents.values()]);

    existing.forEach((id) => documents.delete(id));

    if (documents.size) {
      const missing = [...documents.values()];

      if (OWNED.includes(part)) {
        missing.forEach((document) => (document.owner = user._id));
      }

      if (part === "chats") await leaveForeignProjects(missing, user);

      await collection.insertMany(missing);
    }

    added[part] = documents.size;
    kept[part] = total - documents.size;
  }

  return { added, kept };
}
