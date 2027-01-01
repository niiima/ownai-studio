import ChatSession from "../../models/ChatSession.js";
import Project from "../../models/Project.js";
import User from "../../models/User.js";

import { stopAnswersOf } from "../llama/answers.js";
import { hashPassword } from "./passwords.js";
import { nameKey } from "./rules.js";
import { endOtherSessions } from "./sessions.js";

// Server only. These need an open database connection.

// So that nobody can fill the list of the admin.
const MAX_PENDING = 20;

// What the browser may know about a user.
export const publicUser = ({ _id, name, role, status, createdAt }) => ({
  _id: String(_id),
  name,
  role,
  status,
  createdAt,
});

export const needsSetup = async () => !(await User.exists({ role: "admin" }));

/*
 * Gives chats and projects without an owner to the first admin: those from
 * before there were accounts, and those of an older version of the app that
 * was used again in between.
 */
export async function adoptOwnerless(founderId) {
  for (const model of [Project, ChatSession]) {
    await model.updateMany(
      { owner: null },
      { $set: { owner: founderId } },
      { timestamps: false }
    );
  }
}

/*
 * Adds an account. The first one is the admin, and can only be made on
 * this computer. Returns { user } or { status, problem }.
 */
export async function createAccount({ name, password }, isLocal) {
  // The unique indexes have to be there.
  await User.init();

  const isFirst = await needsSetup();

  if (isFirst && !isLocal) {
    return {
      status: 403,
      problem: "The first account has to be made on the computer that runs the app.",
    };
  }

  if (
    !isFirst &&
    (await User.countDocuments({ status: "pending" })) >= MAX_PENDING
  ) {
    return {
      status: 429,
      problem: "Too many people are waiting for approval. Ask an admin to look at them first.",
    };
  }

  try {
    const user = await User.create({
      name,
      nameKey: nameKey(name),
      password: await hashPassword(password),
      ...(isFirst
        ? { role: "admin", status: "active", founder: true }
        : { role: "user", status: "pending" }),
    });

    return { user };
  } catch (error) {
    if (error.code !== 11000) throw error;

    return {
      status: 409,
      problem: error.keyPattern?.founder
        ? "Someone else just set up this app. Try again to ask for an account."
        : "This name is taken.",
    };
  }
}

const CHANGES = {
  approve: { from: ["pending"], set: { status: "active" } },
  block: { from: ["active"], set: { status: "blocked" } },
  unblock: { from: ["blocked"], set: { status: "active" } },
  makeAdmin: { from: ["active"], set: { role: "admin" } },
  makeUser: { from: ["active", "blocked"], set: { role: "user" } },
  // Someone who was never let in has no chats.
  decline: { from: ["pending"] },
};

let last = Promise.resolve();

/*
 * What an admin does to another user. Returns { user } or { status, problem }.
 *
 * One at a time, and never to oneself, so that one admin always stays.
 */
export function changeUser(adminId, userId, action) {
  const result = last.then(async () => {
    const change = Object.hasOwn(CHANGES, action) ? CHANGES[action] : null;

    if (!change) return { status: 400, problem: "Unknown action" };

    if (String(adminId) === String(userId)) {
      return { status: 400, problem: "You can't change your own account here." };
    }

    // Another admin may have changed that a moment ago.
    if (!(await User.exists({ _id: adminId, role: "admin", status: "active" }))) {
      return { status: 403, problem: "Only an admin can do this." };
    }

    const filter = { _id: userId, status: { $in: change.from } };

    const user = await (change.set
      ? User.findOneAndUpdate(filter, { $set: change.set }, { returnDocument: "after" })
      : User.findOneAndDelete(filter)
    ).lean();

    if (!user) {
      return {
        status: 409,
        problem: "This user was changed in the meantime. Look at the list again.",
      };
    }

    if (["block", "decline"].includes(action)) {
      await endOtherSessions(userId);
      stopAnswersOf(String(userId));
    }

    return { user };
  });

  last = result.catch(() => {});

  return result;
}
