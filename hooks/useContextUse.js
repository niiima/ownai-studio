import { useCallback, useEffect, useMemo, useState } from "react";

import { instructionsOf } from "../lib/chat/buildSystemPrompt";
import { contextOf } from "../lib/chat/contextSize";
import { logError } from "../lib/logError";

const addressOf = (model) =>
  `/api/context?model=${encodeURIComponent(model)}`;

/*
 * How full the context of a chat is. pane: see usePane. Returns
 * { use, realSize, count, checkAgain }:
 *
 *   use         see contextUse, or null while the tokenizer is loading
 *   realSize    the context of the server, or null when it is not known
 *   count(text) its tokens
 *   checkAgain  forgets realSize
 */
export default function useContextUse(pane) {
  const { messages, webAccess, runCommands } = pane;
  const model = pane.engine?.key;

  // Large, so the page does not wait for it.
  const [tools, setTools] = useState(null);

  // { model, size }
  const [real, setReal] = useState(null);

  const realSize = real && real.model === model ? real.size : null;

  useEffect(() => {
    let isCurrent = true;

    import("../lib/chat/contextUse")
      .then((loaded) => isCurrent && setTools(loaded))
      .catch((error) => logError("useContextUse:", error));

    return () => {
      isCurrent = false;
    };
  }, []);

  // Again after each message: an answer can show the real size.
  useEffect(() => {
    if (!model) return;

    let isCurrent = true;

    fetch(addressOf(model))
      .then((response) => response.json())
      .then(({ size = null }) => isCurrent && setReal({ model, size }))
      // Then the size that was set for the model is shown.
      .catch(() => {});

    return () => {
      isCurrent = false;
    };
  }, [model, messages.length]);

  const { maxContext: told, maxReply } = contextOf(pane);
  const maxContext = Math.min(told, realSize || told);
  const system = instructionsOf(pane);

  const use = useMemo(
    () =>
      tools?.contextUse({
        messages,
        system,
        maxContext,
        maxReply,
        webAccess,
        runCommands,
      }) ||
      null,
    [tools, messages, system, maxContext, maxReply, webAccess, runCommands],
  );

  const checkAgain = useCallback(async () => {
    try {
      const response = await fetch(addressOf(model), { method: "DELETE" });
      const { size = null } = await response.json();

      setReal({ model, size });
    } catch (error) {
      logError("checkAgain:", error);
    }
  }, [model]);

  return {
    use,
    realSize,
    count: tools?.countTokens || (() => 0),
    percentUsed: tools?.percentUsed,
    checkAgain,
  };
}
