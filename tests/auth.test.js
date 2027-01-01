import assert from "node:assert/strict";
import { test } from "node:test";

import { countAttempt, forgetAttempts } from "../lib/auth/attempts.js";
import { isPinFormat, readPin, timeLeft } from "../lib/auth/lock.js";
import { hashPassword, isPassword } from "../lib/auth/passwords.js";
import {
  isFromThisApp,
  isFromThisComputer,
  sessionCookie,
} from "../lib/auth/request.js";
import { nameKey, readAccount } from "../lib/auth/rules.js";
import {
  answeringChatIds,
  reserveAnswer,
  stopAnswersOf,
} from "../lib/llama/answers.js";

test("a password is hashed with its own salt, and recognized", async () => {
  const hash = await hashPassword("correct horse");

  assert.ok(!hash.includes("correct"));
  assert.notEqual(hash, await hashPassword("correct horse"));
  assert.equal(await isPassword("correct horse", hash), true);
  assert.equal(await isPassword("correct horsf", hash), false);
});

test("nobody signs in without a user", async () => {
  assert.equal(await isPassword("anything", undefined), false);
});

test("names are compared without case and extra spaces", () => {
  assert.equal(nameKey("  Sara   K "), nameKey("sara k"));
  assert.notEqual(nameKey("Sara"), nameKey("Sarah"));
});

test("a new account needs a name and a long password", () => {
  const password = "long enough";

  assert.deepEqual(readAccount({ name: " نیلوفر ", password }), {
    name: "نیلوفر",
    password,
  });

  assert.ok(readAccount({ name: "  ", password }).problem);
  assert.ok(readAccount({ name: "Sa\u202era", password }).problem);
  assert.ok(readAccount({ name: "x".repeat(41), password }).problem);
  assert.ok(readAccount({ name: "Sara", password: "short" }).problem);
  assert.ok(readAccount({ name: { $ne: null }, password }).problem);
  assert.ok(readAccount(undefined).problem);
});

const request = (remoteAddress, headers = {}, method = "POST") => ({
  method,
  headers,
  socket: { remoteAddress },
});

test("this computer is told from others", () => {
  const isLocal = (...args) => isFromThisComputer(request(...args));

  assert.ok(isLocal("127.0.0.1"));
  assert.ok(isLocal("::1"));
  assert.ok(isLocal("::ffff:127.0.0.1", { "x-forwarded-for": "::1" }));

  assert.ok(!isLocal("192.168.1.5"));
  assert.ok(!isLocal(undefined));

  // Another computer that says it is this one.
  assert.ok(!isLocal("192.168.1.5", { "x-forwarded-for": "127.0.0.1" }));

  // Someone behind a proxy or tunnel on this computer.
  assert.ok(!isLocal("127.0.0.1", { "x-forwarded-for": "203.0.113.7" }));
  assert.ok(!isLocal("127.0.0.1", { forwarded: "for=203.0.113.7" }));
});

test("only pages of this app may change something", () => {
  const isAllowed = (headers, method) =>
    isFromThisApp(request("127.0.0.1", headers, method));

  const host = "localhost:3000";

  assert.ok(isAllowed({ host, origin: "http://localhost:3000" }));
  assert.ok(isAllowed({ host }));
  assert.ok(!isAllowed({ host, origin: "http://localhost:5173" }));
  assert.ok(!isAllowed({ host, origin: "https://example.com" }));
  assert.ok(!isAllowed({ host, origin: "null" }));
  assert.ok(isAllowed({ host, origin: "https://example.com" }, "GET"));
});

test("scripts cannot read the session cookie", () => {
  const cookie = sessionCookie("abc", 60, true);

  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Secure/);
  assert.doesNotMatch(sessionCookie("abc", 60, false), /Secure/);
});

test("attempts run out, and come back after a while", () => {
  const now = Date.now();

  assert.ok(countAttempt("a", 2, now));
  assert.ok(countAttempt("a", 2, now));
  assert.ok(!countAttempt("a", 2, now));
  assert.ok(countAttempt("b", 2, now));
  assert.ok(countAttempt("a", 2, now + 11 * 60 * 1000));

  forgetAttempts("a");
  assert.ok(countAttempt("a", 1, now));
});

test("a PIN has 4 to 12 digits, from any keyboard", () => {
  assert.equal(readPin("۱۲۳۴"), "1234");
  assert.equal(readPin("٠٩12"), "0912");
  assert.equal(readPin({ $ne: null }), "");

  assert.ok(isPinFormat("0000"));
  assert.ok(!isPinFormat("123"));
  assert.ok(!isPinFormat("1234567890123"));
  assert.ok(!isPinFormat("12a4"));
  assert.ok(!isPinFormat("1234\n"));
});

test("the screen locks after the minutes without use", () => {
  const now = Date.now();
  const user = { lockAfter: 5 };
  const ago = (minutes) => new Date(now - minutes * 60 * 1000);

  assert.equal(timeLeft({}, { lastActive: ago(600) }, now), null);
  assert.equal(timeLeft(user, { lastActive: ago(4) }, now), 60 * 1000);
  assert.equal(timeLeft(user, { lastActive: ago(5) }, now), 0);

  // It stays locked, and a session from before the lock is locked too.
  assert.equal(timeLeft(user, { lastActive: ago(0), lockedAt: ago(1) }, now), 0);
  assert.equal(timeLeft(user, {}, now), 0);
});

test("answers are listed and stopped per user", () => {
  reserveAnswer("chat-1", { type: "answer" }, "sara");
  reserveAnswer("chat-2", { type: "answer" }, "ali");

  assert.deepEqual(answeringChatIds("sara"), ["chat-1"]);
  assert.deepEqual(answeringChatIds("nobody"), []);

  stopAnswersOf("sara");
});
