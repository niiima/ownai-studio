/*
 * Sets a new password for someone who forgot it, on the computer that
 * runs the app. Says what it would do, and does it with --apply:
 *
 *   npm run reset-password -- "Sara"
 *   npm run reset-password -- "Sara" --apply
 */
import { createInterface } from "node:readline/promises";

import mongoose from "mongoose";

import { dbConnect } from "../config/db.js";
import { hashPassword } from "../lib/auth/passwords.js";
import { nameKey, passwordProblem } from "../lib/auth/rules.js";
import { endOtherSessions } from "../lib/auth/sessions.js";
import User from "../models/User.js";

const args = process.argv.slice(2);
const name = args.find((arg) => arg !== "--apply");

async function run() {
  if (!name) throw new Error('Add the name, such as: npm run reset-password -- "Sara"');

  await dbConnect();

  const { host, name: database } = mongoose.connection;
  const user = await User.findOne({ nameKey: nameKey(name) });

  console.log(`Database: ${database} on ${host}`);

  if (!user) throw new Error(`There is no user "${name}".`);

  console.log(`User: ${user.name} (${user.role}, ${user.status})`);

  if (!args.includes("--apply")) {
    console.log("Nothing was changed. Add --apply to set a new password.");
    return;
  }

  const input = createInterface({ input: process.stdin, output: process.stdout });
  const password = await input.question("New password (it is shown while you type): ");

  input.close();

  const problem = passwordProblem(password);

  if (problem) throw new Error(problem);

  await User.updateOne(
    { _id: user._id },
    { $set: { password: await hashPassword(password) } }
  );
  await endOtherSessions(user._id);

  console.log("The password was changed. Sign in with it.");
}

try {
  await run();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

await mongoose.disconnect();
