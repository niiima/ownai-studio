import { useCallback, useEffect, useRef } from "react";

import { sendJson } from "../lib/sendJson";

// How often use of the app is told to the server, and the time checked.
const TELL_EVERY = 10 * 1000;
const LOOK_EVERY = 5 * 1000;

const CHANNEL = "screen-lock";
const INPUTS = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"];

/*
 * Tells the server that the person is there, and looks when the time is
 * up. The server decides whether the screen is locked: the app can be
 * open in more than one tab.
 *
 * account: what /api/auth/me answered, and receivedAt.
 * onCheck: asks it again. onUnknown: the time is up, but the server does
 * not answer.
 *
 * Returns a function that makes the other tabs ask too.
 */
export default function useScreenLock({ account, onCheck, onUnknown }) {
  const left = account?.lock?.left;
  const after = account?.lock?.after;
  const isOn = left > 0;

  const channelRef = useRef(null);
  const untilRef = useRef(0);

  useEffect(() => {
    if (isOn) untilRef.current = account.receivedAt + left;
  }, [isOn, account, left]);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;

    const channel = new BroadcastChannel(CHANNEL);

    channel.onmessage = () => onCheck();
    channelRef.current = channel;

    return () => {
      channelRef.current = null;
      channel.close();
    };
  }, [onCheck]);

  useEffect(() => {
    if (!isOn) return;

    let toldAt = 0;
    let isUntold = false;
    let isChecking = false;
    let isOver = false;
    let place = null;

    const check = async () => {
      if (isChecking) return;

      isChecking = true;
      const isAnswered = await onCheck();
      isChecking = false;

      if (!isAnswered && !isOver) onUnknown();
    };

    const tell = async () => {
      // Too late: the server has locked it.
      if (Date.now() >= untilRef.current) return check();

      toldAt = Date.now();
      isUntold = false;

      try {
        await sendJson("/api/auth/active", "POST", undefined, "");
        untilRef.current = Math.max(
          untilRef.current,
          toldAt + after * 60 * 1000
        );
      } catch (error) {
        if (error.code === "locked" || error.code === "signed_out") check();
        else isUntold = true;
      }
    };

    const handleInput = (event) => {
      if (event.type === "pointermove") {
        // Browsers also send it when the page moves under a still mouse.
        const next = `${event.screenX} ${event.screenY}`;
        const isStill = place === null || place === next;

        place = next;
        if (isStill) return;
      }

      isUntold = true;
      if (Date.now() - toldAt >= TELL_EVERY) tell();
    };

    const look = () => {
      if (Date.now() >= untilRef.current) check();
      else if (isUntold && Date.now() - toldAt >= TELL_EVERY) tell();
    };

    const timer = setInterval(look, LOOK_EVERY);
    const options = { capture: true, passive: true };

    INPUTS.forEach((type) => window.addEventListener(type, handleInput, options));

    // After the computer slept, timers can be late.
    document.addEventListener("visibilitychange", look);

    return () => {
      isOver = true;
      clearInterval(timer);
      INPUTS.forEach((type) =>
        window.removeEventListener(type, handleInput, options)
      );
      document.removeEventListener("visibilitychange", look);
    };
  }, [isOn, after, onCheck, onUnknown]);

  return useCallback(() => channelRef.current?.postMessage("changed"), []);
}
