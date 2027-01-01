import { randomUUID } from "node:crypto";

/*
 * Server only. The commands that wait for an admin, by id. A command is
 * kept here as it will run: the page only sends its id back, so it can't
 * approve anything else, and each can be decided once.
 *
 * Global, because "next dev" loads this file again after a change, and
 * because the routes of the app do not share one copy of it.
 */
const waiting = (globalThis.ownaiCommandApprovals ??= new Map());

/*
 * Where an admin does not want to be asked each time, by chat id:
 *
 *   scope          "answer": until this answer ends. "chat": until the
 *                  admin signs out, turns it off, or this app restarts
 *   sessionId      the sign-in of the admin who chose it
 *   folder, image  what it was chosen for
 *
 * Only in memory, so that it never outlives what the admin remembers.
 */
const always = (globalThis.ownaiCommandAlways ??= new Map());

// Someone who comes back after this has forgotten what it was about.
const MAX_WAIT = 30 * 60 * 1000;

/*
 * Waits until the command is decided. Returns { id, decision }, where
 * decision becomes "approved", "denied" or "late". It fails when signal
 * ends the answer.
 */
export function askApproval(
  { chatId, command, folder, image },
  signal,
  maxWait = MAX_WAIT,
) {
  const id = randomUUID();

  const decision = new Promise((resolve, reject) => {
    const finish = (settle, value) => {
      waiting.delete(id);
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      settle(value);
    };

    const stop = () => finish(reject, signal.reason);
    const timer = setTimeout(() => finish(resolve, "late"), maxWait);

    timer.unref?.();

    if (signal?.aborted) return stop();

    signal?.addEventListener("abort", stop, { once: true });

    waiting.set(id, {
      chatId,
      command,
      folder,
      image,
      decide: (isApproved) =>
        finish(resolve, isApproved ? "approved" : "denied"),
    });
  });

  // It can end before anyone waits for it.
  decision.catch(() => {});

  return { id, decision };
}

/*
 * Returns whether there was such a command in this chat.
 *
 * remember: { scope, sessionId }, to approve the next ones too. The
 * folder is the one that was shown with this command.
 */
export function decide({ chatId, id, isApproved, remember }) {
  const found = waiting.get(id);

  if (!found || found.chatId !== chatId) return false;

  if (isApproved && remember) {
    const { folder, image } = found;

    always.set(chatId, { ...remember, folder, image });
  }

  found.decide(isApproved);

  return true;
}

// "answer", "chat" or null.
export const alwaysScope = (chatId) => always.get(chatId)?.scope ?? null;

// scope: only when it is this one.
export function endAlways(chatId, scope) {
  if (!scope || alwaysScope(chatId) === scope) always.delete(chatId);
}

export const endEveryAlways = () => always.clear();

/*
 * Whether the next command of a chat runs without asking. Asked again for
 * each command, because the admin can be gone by then.
 *
 * readSession(id): { user, isLocked }, see lib/auth/sessions.js.
 */
export async function isAlwaysApproved({ chatId, folder, image }, readSession) {
  const found = always.get(chatId);

  if (!found) return false;

  const { user, isLocked } = await readSession(found.sessionId);

  // It was turned off or changed meanwhile.
  if (always.get(chatId) !== found) return false;

  if (
    found.folder !== folder ||
    found.image !== image ||
    user?.role !== "admin" ||
    user.status !== "active"
  ) {
    always.delete(chatId);

    return false;
  }

  // Nobody is there to watch. It goes on after the screen is unlocked.
  return !isLocked;
}
