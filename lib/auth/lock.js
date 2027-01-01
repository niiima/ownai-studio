/*
 * The screen lock: a short PIN, asked for after some minutes without
 * use. The browser and the server both use this. No database here.
 */
export const MIN_PIN_LENGTH = 4;
export const MAX_PIN_LENGTH = 12;

// Minutes without use. 0 would be no lock.
export const LOCK_AFTER = [1, 2, 5, 10, 15, 30, 60];
export const DEFAULT_LOCK_AFTER = 5;

// After this many wrong PINs, only the account password unlocks.
export const MAX_PIN_TRIES = 5;

const ZEROS = ["۰", "٠"];

// A Persian or Arabic keyboard types other digits.
export const readPin = (text) =>
  typeof text === "string"
    ? text.replace(/[۰-۹٠-٩]/g, (digit) => {
        const code = digit.charCodeAt(0);
        const zero = ZEROS.map((one) => one.charCodeAt(0)).find(
          (one) => code >= one && code < one + 10
        );

        return String(code - zero);
      })
    : "";

export const isPinFormat = (pin) =>
  /^[0-9]+$/.test(pin) &&
  pin.length >= MIN_PIN_LENGTH &&
  pin.length <= MAX_PIN_LENGTH;

/*
 * How long until the screen locks, in milliseconds, 0 when it is locked,
 * or null when the user has no lock. A session from before there was a
 * lock has no lastActive, and counts as locked.
 */
export function timeLeft(user, session, now = Date.now()) {
  if (!user.lockAfter) return null;
  if (session.lockedAt) return 0;

  const until = Number(session.lastActive || 0) + user.lockAfter * 60 * 1000;

  return Math.max(0, until - now);
}
