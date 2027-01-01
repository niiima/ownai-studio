import { createHash, randomBytes } from "node:crypto";

import Session from "../../models/Session.js";
import User from "../../models/User.js";

import { MAX_PIN_TRIES, timeLeft } from "./lock.js";
import { COOKIE, isHttps, sessionCookie } from "./request.js";

// Server only. These need an open database connection.

const DAYS = 30;

const hash = (token) => createHash("sha256").update(token).digest("hex");

export const sessionId = (req) => {
  const token = req.cookies?.[COOKIE];

  return typeof token === "string" && token ? hash(token) : null;
};

export async function startSession(req, res, userId) {
  const token = randomBytes(32).toString("base64url");
  const seconds = DAYS * 24 * 60 * 60;

  await Session.create({
    _id: hash(token),
    user: userId,
    expiresAt: new Date(Date.now() + seconds * 1000),
  });

  res.setHeader("Set-Cookie", sessionCookie(token, seconds, isHttps(req)));
}

export async function endSession(req, res) {
  const id = sessionId(req);

  if (id) await Session.deleteOne({ _id: id });

  res.setHeader("Set-Cookie", sessionCookie("", 0, isHttps(req)));
}

// Signs the person out everywhere, except in the browser of req.
export const endOtherSessions = (userId, req) =>
  Session.deleteMany({
    user: userId,
    ...(req ? { _id: { $ne: sessionId(req) } } : {}),
  });

/*
 * Who uses this browser: { user, left, isLocked, isPinBlocked }. user is
 * without the password and the PIN, or null. left: see timeLeft.
 */
export const findSignedIn = (req) => readSession(sessionId(req));

// The same by the id of a session, for work that goes on without a request.
export async function readSession(id) {
  const session =
    id &&
    (await Session.findOne({ _id: id, expiresAt: { $gt: new Date() } }).lean());

  const user =
    session &&
    (await User.findById(session.user).select("-password -pin").lean());

  if (!user || user.status === "blocked") return { user: null };

  const left = timeLeft(user, session);
  const isLocked = left === 0;

  // Also when the minutes are changed in another browser, it stays locked.
  if (isLocked && !session.lockedAt) await lockById(id);

  return {
    user,
    left,
    isLocked,
    isPinBlocked: isLocked && session.pinTries >= MAX_PIN_TRIES,
  };
}

const lockById = (id) =>
  Session.updateOne({ _id: id }, { $set: { lockedAt: new Date() } });

export const lockSession = (req) => lockById(sessionId(req));

export const unlockSession = (req) =>
  Session.updateOne(
    { _id: sessionId(req) },
    { $set: { lastActive: new Date(), pinTries: 0 }, $unset: { lockedAt: 1 } }
  );

// The person is there.
export const keepActive = (req) =>
  Session.updateOne(
    { _id: sessionId(req), lockedAt: null },
    { $set: { lastActive: new Date() } }
  );

// Returns how many there were with this one, or null when none is left.
export async function countPinTry(req) {
  const session = await Session.findOneAndUpdate(
    { _id: sessionId(req), pinTries: { $not: { $gte: MAX_PIN_TRIES } } },
    { $inc: { pinTries: 1 } },
    { returnDocument: "after" }
  ).lean();

  return session ? session.pinTries : null;
}
