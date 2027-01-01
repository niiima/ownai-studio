import { createHash, randomBytes } from "node:crypto";

import Session from "../../models/Session.js";
import User from "../../models/User.js";

import { COOKIE, isHttps, sessionCookie } from "./request.js";

// Server only. These need an open database connection.

const DAYS = 30;

const hash = (token) => createHash("sha256").update(token).digest("hex");

const sessionId = (req) => {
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

// The user of this browser, without the password, or null.
export async function findUser(req) {
  const id = sessionId(req);

  const session =
    id &&
    (await Session.findOne({ _id: id, expiresAt: { $gt: new Date() } }).lean());

  const user =
    session && (await User.findById(session.user).select("-password").lean());

  return user && user.status !== "blocked" ? user : null;
}
