import { useEffect, useState } from "react";

import {
  ExternalLinkIcon,
  PlayIcon,
  ShieldAlertIcon,
  SquareIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";

import { logError } from "../../lib/logError";
import { sendJson } from "../../lib/sendJson";

import ProjectTools from "./ProjectTools";

const PREVIEW_API = "/api/commands/preview";

// A preview can end by itself.
const CHECK_INTERVAL = 5000;

const ROW =
  "flex flex-wrap items-center gap-2 rounded-lg bg-muted/40 px-3 py-1.5";

const nameOf = ({ dir, command }) =>
  `${dir || "The whole folder"} (${command || "index.html"})`;

// The address goes to a tab that was opened by the click itself. Browsers
// block one that opens later.
function openTab() {
  const tab = window.open("about:blank", "_blank");

  if (tab) tab.opener = null;

  return tab;
}

/*
 * Above the message box, for admins: whether commands run without asking,
 * the preview of what is in the folder, and adding projects to it.
 *
 * commands: those of the answer being written. They can change both.
 * changes: { count, dir } of the projects that were added or installed.
 */
export default function CommandBar({ pane, commands, changes, onChanged }) {
  const { chatId, runCommands, canRunCommands } = pane;

  const [scope, setScope] = useState(null);
  const [preview, setPreview] = useState(null);
  const [targets, setTargets] = useState([]);
  const [chosen, setChosen] = useState("");
  const [isStarting, setIsStarting] = useState(false);
  const [problem, setProblem] = useState(null);

  const progress = `${changes.count} ${commands?.map(({ status }) => status).join() ?? "none"}`;
  const isOpen = preview?.status === "running";

  useEffect(() => {
    if (changes.count) setChosen(changes.dir);
  }, [changes]);

  useEffect(() => {
    if (!runCommands || !chatId) return setScope(null);

    let isCurrent = true;

    sendJson(`/api/commands/always?chatId=${chatId}`, "GET")
      .then((answer) => isCurrent && setScope(answer.scope))
      .catch((error) => logError("always:", error));

    return () => {
      isCurrent = false;
    };
  }, [chatId, runCommands, progress]);

  useEffect(() => {
    if (!canRunCommands || isStarting) return;

    let isCurrent = true;

    const load = () =>
      sendJson(PREVIEW_API, "GET")
        .then((answer) => {
          if (!isCurrent) return;

          setPreview(answer.preview);
          setTargets(answer.targets);
        })
        // Another computer, or commands are turned off.
        .catch(() => {
          if (!isCurrent) return;

          setPreview(null);
          setTargets([]);
        });

    load();

    const timer = isOpen && setInterval(load, CHECK_INTERVAL);

    return () => {
      isCurrent = false;
      clearInterval(timer);
    };
  }, [canRunCommands, runCommands, progress, isStarting, isOpen]);

  const target = targets.find(({ dir }) => dir === chosen) ?? targets[0];

  const start = async () => {
    const tab = openTab();

    setIsStarting(true);
    setProblem(null);

    try {
      const answer = await sendJson(
        PREVIEW_API,
        "POST",
        { dir: target.dir },
        "The preview was not started"
      );

      setPreview(answer.preview);

      if (answer.preview?.url && tab) tab.location = answer.preview.url;
      else tab?.close();
    } catch (error) {
      tab?.close();
      setProblem(error.message);
    } finally {
      setIsStarting(false);
    }
  };

  const change = async (url, done) => {
    setProblem(null);

    try {
      await sendJson(url, "DELETE", undefined, "This was not changed");
      done();
    } catch (error) {
      setProblem(error.message);
    }
  };

  const stop = () => change(PREVIEW_API, () => setPreview(null));

  const isShown = isOpen || isStarting;
  const canStart = runCommands && target && !isShown;

  const canAdd = canRunCommands && runCommands;

  if (!scope && !isShown && !canAdd && !problem) return null;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-1.5 px-4 pb-2 text-xs text-muted-foreground">
      {scope && (
        <div role="status" className={ROW}>
          <ShieldAlertIcon className="size-4 shrink-0 text-[var(--app-accent-soft)]" />

          <span className="min-w-0 flex-1">
            Commands run without asking{" "}
            {scope === "answer" ? "until this answer ends." : "in this chat."}
          </span>

          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              change(`/api/commands/always?chatId=${chatId}`, () =>
                setScope(null)
              )
            }
          >
            Ask again
          </Button>
        </div>
      )}

      {isShown && (
        <div role="status" className={ROW}>
          <PlayIcon className="size-4 shrink-0" />

          <span dir="auto" className="min-w-0 flex-1 truncate">
            {isStarting
              ? "Starting the preview…"
              : `Preview: ${nameOf(preview)}`}
          </span>

          {isOpen && !isStarting && (
            <Button asChild size="sm" variant="outline">
              <a href={preview.url} target="_blank" rel="noopener noreferrer">
                <ExternalLinkIcon />
                Open
              </a>
            </Button>
          )}

          <Button type="button" size="sm" variant="outline" onClick={stop}>
            <SquareIcon className="fill-current" />
            Stop
          </Button>
        </div>
      )}

      {canAdd && (
        <ProjectTools progress={progress} onChanged={onChanged}>
          {canStart && (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                title={`Runs ${nameOf(target)} without internet, and opens it in a new tab`}
                onClick={start}
              >
                <PlayIcon />
                Preview
              </Button>

              {targets.length > 1 && (
                <select
                  aria-label="What to preview"
                  className="h-8 max-w-64 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                  value={target.dir}
                  onChange={(event) => setChosen(event.target.value)}
                >
                  {targets.map((one) => (
                    <option key={one.dir} value={one.dir}>
                      {nameOf(one)}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}
        </ProjectTools>
      )}

      {canStart && preview?.problem && (
        <div role="alert">
          <p className="m-0 text-destructive">
            The preview of {nameOf(preview)} stopped. {preview.problem}
          </p>

          {preview.output && (
            <pre
              dir="auto"
              className="m-0 mt-1 max-h-40 overflow-auto rounded-md bg-muted/40 p-2 font-mono whitespace-pre-wrap wrap-anywhere"
            >
              {preview.output}
            </pre>
          )}
        </div>
      )}

      {problem && (
        <p role="alert" className="m-0 text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}
