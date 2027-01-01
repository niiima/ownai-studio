import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = promisify(scrypt);

const KEY_LENGTH = 64;
const COST = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

// The same letters can be typed in more than one way.
const read = (password) => password.normalize("NFKC");

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(read(password), salt, KEY_LENGTH, COST);

  return `scrypt:${salt.toString("hex")}:${key.toString("hex")}`;
}

// For a name that does not exist, so that it takes as long as one that does.
const NOBODY = `scrypt:${"0".repeat(32)}:${"0".repeat(KEY_LENGTH * 2)}`;

// hash: what hashPassword returned, or undefined when there is no user.
export async function isPassword(password, hash) {
  const [, salt, key] = (hash || NOBODY).split(":");

  const derived = await derive(
    read(password),
    Buffer.from(salt, "hex"),
    KEY_LENGTH,
    COST
  );

  return timingSafeEqual(derived, Buffer.from(key, "hex")) && Boolean(hash);
}
