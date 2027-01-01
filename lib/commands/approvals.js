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

// Someone who comes back after this has forgotten what it was about.
const MAX_WAIT = 30 * 60 * 1000;

/*
 * Waits until the command is decided. Returns { id, decision }, where
 * decision becomes "approved", "denied" or "late". It fails when signal
 * ends the answer.
 */
export function askApproval({ chatId, command }, signal, maxWait = MAX_WAIT) {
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
      decide: (isApproved) =>
        finish(resolve, isApproved ? "approved" : "denied"),
    });
  });

  // It can end before anyone waits for it.
  decision.catch(() => {});

  return { id, decision };
}

// Returns whether there was such a command in this chat.
export function decide({ chatId, id, isApproved }) {
  const found = waiting.get(id);

  if (!found || found.chatId !== chatId) return false;

  found.decide(isApproved);

  return true;
}
