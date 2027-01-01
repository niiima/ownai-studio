/*
 * Server only. Slows down guessing of passwords. In memory: a restart
 * of the app forgets it.
 */
const WINDOW = 10 * 60 * 1000;
const MAX_KEYS = 10000;

const attempts = (globalThis.ownaiAttempts ??= new Map());

/*
 * Counts one attempt, and returns whether it is allowed. It counts before
 * the password is checked, so that many at once do not get through.
 */
export function countAttempt(key, limit, now = Date.now()) {
  let entry = attempts.get(key);

  if (!entry || entry.until <= now) {
    if (attempts.size >= MAX_KEYS) {
      attempts.forEach(({ until }, old) => {
        if (until <= now) attempts.delete(old);
      });

      if (attempts.size >= MAX_KEYS) return false;
    }

    entry = { count: 0, until: now + WINDOW };
    attempts.set(key, entry);
  }

  entry.count += 1;

  return entry.count <= limit;
}

export const forgetAttempts = (key) => attempts.delete(key);
