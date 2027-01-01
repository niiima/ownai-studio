import { useCallback, useState } from "react";

import {
  ChevronDownIcon,
  ChevronRightIcon,
  ShieldQuestionIcon,
  TerminalIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";

import { showHidden } from "../../lib/commands/commandText";

const BOX =
  "mb-2.5 overflow-hidden rounded-lg bg-muted/40 text-[13px] text-muted-foreground";

const CODE =
  "m-0 max-h-72 overflow-auto rounded-md bg-background/70 p-2.5 text-left font-mono text-xs whitespace-pre-wrap wrap-anywhere";

const firstLine = (command) => showHidden(command).trim().split("\n")[0];

function describe({ status, exitCode }) {
  if (status === "running") return "Running…";
  if (status === "denied") return "Denied";
  if (status === "failed") return "Did not run";
  if (status === "stopped") return "Stopped";

  return exitCode ? `Exit code ${exitCode}` : "Done";
}

// Whether a box that scrolls is too small for its text.
function useIsCut(text) {
  const [isCut, setIsCut] = useState(false);

  const ref = useCallback(
    (box) => {
      const check = () => setIsCut(box.scrollHeight > box.clientHeight + 1);
      // Calls check at the start too.
      const observer = new ResizeObserver(check);

      observer.observe(box);

      return () => observer.disconnect();
    },
    [text],
  );

  return [ref, isCut];
}

// What waits for the admin. It says so when not all of a command is in view.
function Approval({ step, onDecide }) {
  const [isSent, setIsSent] = useState(false);
  const [problem, setProblem] = useState(null);

  const text = showHidden(step.command);
  const [box, isCut] = useIsCut(text);
  const lines = text.split("\n").length;

  const decide = async (approve, always) => {
    setIsSent(true);
    setProblem(null);

    try {
      await onDecide(step.approvalId, approve, always);
    } catch (error) {
      setProblem(error.message);
      setIsSent(false);
    }
  };

  return (
    <div
      role="group"
      aria-label="A command waits for your approval"
      className="mb-2.5 flex flex-col gap-2 rounded-lg border border-ring/60 bg-muted/40 p-3 text-[13px]"
    >
      <p className="m-0 flex items-center gap-2 font-semibold">
        <ShieldQuestionIcon className="size-4 shrink-0" />
        Run this command?
      </p>

      {step.reason && (
        <p dir="auto" className="m-0 wrap-anywhere text-muted-foreground">
          {step.reason}
        </p>
      )}

      <pre ref={box} dir="ltr" className={`${CODE} text-foreground`}>
        {text}
      </pre>

      {isCut && (
        <p role="alert" className="m-0 text-xs font-semibold text-destructive">
          Not all of it is in view{lines > 1 && `: it has ${lines} lines`}. Scroll
          in the box and read the rest before you approve.
        </p>
      )}

      <p className="m-0 text-xs wrap-anywhere text-muted-foreground">
        It can read, change and delete everything in{" "}
        <bdi dir="ltr" className="font-mono">
          {step.folder}
        </bdi>
        , and has no internet.
      </p>

      {problem && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {problem}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={isSent}
          onClick={() => decide(true)}
        >
          Approve
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isSent}
          onClick={() => decide(false)}
        >
          Deny
        </Button>

        <span className="ml-auto flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
          Always approve:
          <Button
            type="button"
            size="sm"
            variant="ghost"
            title="Run this and the next commands, until this answer ends"
            disabled={isSent}
            onClick={() => decide(true, "answer")}
          >
            This answer
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            title="Run all commands of this chat without asking, until you turn it off, sign out or restart the app"
            disabled={isSent}
            onClick={() => decide(true, "chat")}
          >
            This chat
          </Button>
        </span>
      </div>
    </div>
  );
}

function Command({ step }) {
  const [isOpen, setIsOpen] = useState(false);

  const isRunning = step.status === "running";
  const isBad = ["failed", "stopped"].includes(step.status) || step.exitCode > 0;
  const Chevron = isOpen ? ChevronDownIcon : ChevronRightIcon;

  return (
    <div className={BOX}>
      <button
        type="button"
        aria-expanded={isOpen}
        className="flex w-full cursor-pointer items-center gap-[7px] border-0 bg-transparent px-2.5 py-2 text-left text-inherit"
        onClick={() => setIsOpen(!isOpen)}
      >
        <Chevron className="size-[15px] shrink-0" />
        <TerminalIcon className="size-3.5 shrink-0" />

        <span dir="ltr" className="min-w-0 flex-1 truncate font-mono text-xs">
          {firstLine(step.command)}
        </span>

        <span
          role="status"
          className={`shrink-0 font-semibold ${isRunning ? "chat-shimmer" : ""} ${isBad ? "text-destructive" : ""}`}
        >
          {describe(step)}
        </span>
      </button>

      {isOpen && (
        <div className="flex flex-col gap-2 px-3 pb-3">
          {step.reason && (
            <p dir="auto" className="m-0 wrap-anywhere">
              {step.reason}
            </p>
          )}

          <pre dir="ltr" className={`${CODE} text-foreground/90`}>
            {showHidden(step.command)}
          </pre>

          {step.isAuto && <p className="m-0">Approved automatically.</p>}

          {step.problem && (
            <p className="m-0 wrap-anywhere text-destructive">{step.problem}</p>
          )}

          {step.status === "stopped" && (
            <p className="m-0">
              It was stopped while it ran. It may have changed files.
            </p>
          )}

          {step.output ? (
            <pre dir="auto" className={CODE}>
              {step.output}
            </pre>
          ) : (
            step.status === "done" && <p className="m-0">No output</p>
          )}
        </div>
      )}
    </div>
  );
}

/*
 * The commands of an answer, see CommandStepSchema in
 * models/ChatSession.js, and the one that waits for approval.
 */
export default function CommandSteps({ steps, onDecide }) {
  return steps?.map((step, index) =>
    step.status === "waiting" ? (
      <Approval key={index} step={step} onDecide={onDecide} />
    ) : (
      <Command key={index} step={step} />
    )
  );
}
