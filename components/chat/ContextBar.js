import { Popover } from "radix-ui";

import { Button } from "@/components/ui/button";
import { InputGroupButton } from "@/components/ui/input-group";

const number = (value) => value.toLocaleString("en-US");

function Row({ label, tokens }) {
  return (
    <div className="flex justify-between gap-4">
      <dt>{label}</dt>
      <dd className="m-0 text-foreground tabular-nums">{number(tokens)}</dd>
    </div>
  );
}

/*
 * How full the model's context is, as a small bar in the message box. A
 * click shows what takes the room.
 *
 * context: see useContextUse. draft: the tokens being written.
 * onCompact: undefined when there is nothing to compact.
 */
export default function ContextBar({ context, draft, onCompact }) {
  const { use, realSize, percentUsed, checkAgain } = context;

  if (!use) return null;

  const percent = percentUsed(use, draft);
  const used = use.instructions + use.summary + use.messages + draft;

  const color =
    percent >= 95
      ? "bg-destructive"
      : percent >= 75
        ? "bg-primary"
        : "bg-muted-foreground";

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <InputGroupButton
          className="shrink-0 gap-1.5 rounded-full px-2 font-normal text-muted-foreground tabular-nums data-[state=open]:bg-muted"
          title="How full the model's context is"
          aria-label={`Context ${percent}% full`}
        >
          <span className="h-1.5 w-10 overflow-hidden rounded-full bg-border">
            <span
              className={`block h-full rounded-full transition-[width] ${color}`}
              style={{ width: `${percent}%` }}
            />
          </span>
          {percent}%
        </InputGroupButton>
      </Popover.Trigger>

      <Popover.Portal>
        <div className="chat-ui dark">
          <Popover.Content
            side="top"
            align="end"
            sideOffset={8}
            collisionPadding={12}
            className="z-200 w-72 rounded-xl border border-border bg-card p-3.5 text-xs text-muted-foreground shadow-lg outline-none"
          >
            <p className="m-0 mb-2.5 text-sm font-medium text-foreground first-letter:uppercase">
              {use.leftOut > 0 && "Full: "}about {number(used)} of{" "}
              {number(use.room)} tokens
            </p>

            <dl className="m-0 space-y-1">
              <Row label="Instructions" tokens={use.instructions} />
              {use.summary > 0 && <Row label="Summary" tokens={use.summary} />}
              <Row label="Messages" tokens={use.messages} />
              {draft > 0 && <Row label="Being written" tokens={draft} />}
              <Row label="Kept free for the answer" tokens={use.reply} />
              <Row label="Whole context" tokens={use.size} />
            </dl>

            {use.leftOut > 0 && (
              <p className="m-0 mt-2.5 text-destructive">
                {use.leftOut === 1
                  ? "The oldest message no longer fits, so the model does not see it."
                  : `The oldest ${use.leftOut} messages no longer fit, so the model does not see them.`}
              </p>
            )}

            {use.isShortened && (
              <p className="m-0 mt-2.5 text-destructive">
                A file does not fit. The model only sees its beginning.
              </p>
            )}

            <p className="m-0 mt-2.5">
              {realSize ? (
                <>
                  The model server can read {number(realSize)} tokens at once.{" "}
                  <button
                    type="button"
                    className="cursor-pointer border-0 bg-transparent p-0 text-xs text-[var(--app-accent-soft)] hover:underline"
                    title="After you started the server with another context size"
                    onClick={checkAgain}
                  >
                    Check again
                  </button>
                </>
              ) : (
                "This is the size set for the model. The server has not said how much it can really read."
              )}
            </p>

            <Popover.Close asChild>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-3 w-full"
                disabled={!onCompact}
                onClick={onCompact}
              >
                Compact this chat
              </Button>
            </Popover.Close>
          </Popover.Content>
        </div>
      </Popover.Portal>
    </Popover.Root>
  );
}
