import mongoose from "mongoose";

import ChatSession from "../../models/ChatSession.js";
import LlamaModel from "../../models/LlamaModel.js";
import Project from "../../models/Project.js";

import { BACKUP_PARTS, buildBackup, readBackup } from "./backupFile.js";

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
      chats: ChatSession.collection.name,
      // From the first versions of the app. Not shown any more.
      oldMessages: "chatmessages",
      models: LlamaModel.collection.name,
    }[part]
  );

/*
 * Projects and chats are private, so a backup has only those of the user.
 * What belongs to nobody is for admins: others may not add models, which
 * can have any server address.
 */
const OWNED = ["projects", "chats"];

const partsOf = (user) => (user.role === "admin" ? BACKUP_PARTS : OWNED);

// These need an open database connection.

export async function createBackup(user) {
  const data = {};

  for (const part of partsOf(user)) {
    data[part] = await collectionOf(part)
      .find(OWNED.includes(part) ? { owner: user._id } : {})
      .toArray();
  }

  return EJSON.stringify(buildBackup(data));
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
 * Returns { problem }, or { added, kept } with a count for each part.
 */
export async function restoreBackup(body, user) {
  let backup;

  try {
    backup = EJSON.deserialize(body);
  } catch {
    return { problem: "This backup is damaged. Nothing was restored." };
  }

  const { data, problem } = readBackup(
    backup,
    (value) => value instanceof mongoose.Types.ObjectId
  );

  if (problem) return { problem };

  const added = {};
  const kept = {};

  for (const part of partsOf(user)) {
    const collection = collectionOf(part);

    const documents = new Map(
      data[part].map((document) => [String(document._id), document])
    );

    const total = documents.size;

    const existing = await collection
      .find(
        { _id: { $in: [...documents.values()].map(({ _id }) => _id) } },
        { projection: { _id: 1 } }
      )
      .toArray();

    existing.forEach(({ _id }) => documents.delete(String(_id)));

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
