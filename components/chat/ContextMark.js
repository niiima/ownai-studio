import { useState } from "react";

import { Button } from "@/components/ui/button";

import Markdown from "./Markdown";

function Line({ children }) {
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
      <div className="flex max-w-[80%] flex-wrap items-center justify-center gap-x-1 text-center">
        {children}
      </div>
    </div>
  );
}

// Between what no longer fits in the context and what does.
export function LeftOutMark() {
  return <Line>The model no longer sees the messages above</Line>;
}

/*
 * After the messages that /compact covers. isCurrent: the newest summary,
 * because the model reads no other one. onUndo: when it can be undone now.
 */
export function SummaryMark({ summary, markdown, isCurrent, onUndo }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div>
      <Line>
        <span>
          {isCurrent
            ? "Compacted: the model reads a summary of the messages above"
            : "Compacted here before"}
        </span>

        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-expanded={isOpen}
          onClick={() => setIsOpen(!isOpen)}
        >
          {isOpen ? "Hide summary" : "Show summary"}
        </Button>

        {onUndo && (
          <Button type="button" variant="ghost" size="xs" onClick={onUndo}>
            Undo
          </Button>
        )}
      </Line>

      {isOpen && (
        <div
          dir="auto"
          className="mt-3 rounded-lg bg-muted/40 px-3.5 py-2.5 text-sm"
        >
          <Markdown content={summary.content} enabled={markdown} />
        </div>
      )}
    </div>
  );
}
