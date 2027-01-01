import { useEffect, useRef, useState } from "react";

import { DownloadIcon, FolderPlusIcon, PackageIcon, SquareIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

import { importProject } from "../../lib/files/importProject";
import { sendJson } from "../../lib/sendJson";

import { INPUT } from "../Settings/ModelSettings";

const INSTALL_API = "/api/commands/install";

const CHECK_INTERVAL = 2000;

const PANEL = "flex flex-col gap-2 rounded-lg bg-muted/40 p-3";

const nameOf = (dir) => dir || "the whole folder";

function addedText({ dir, count, skipped }) {
  const shown = skipped.slice(0, 5).join(", ");
  const more = skipped.length > 5 ? ` and ${skipped.length - 5} more` : "";

  return `Added ${count} ${count === 1 ? "file" : "files"} to the folder ${dir}.${
    skipped.length ? ` Left out: ${shown}${more}.` : ""
  }`;
}

/*
 * For admins, in the bar above the message box: adding a project to the
 * folder for commands, and installing its packages.
 *
 * progress: changes when a command may have changed the folder.
 * onChanged(dir): after this has changed it.
 */
export default function ProjectTools({ progress, onChanged, children }) {
  const [install, setInstall] = useState(null);
  const [projects, setProjects] = useState([]);
  const [chosen, setChosen] = useState(null);

  // "add", "install" or null.
  const [panel, setPanel] = useState(null);
  const [link, setLink] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  const [added, setAdded] = useState(null);
  const [problem, setProblem] = useState(null);

  // The end of an install is only news to who saw it run.
  const sawRunning = useRef(false);
  const fileRef = useRef(null);

  const isRunning = install?.status === "running";

  useEffect(() => {
    let isCurrent = true;

    const load = () =>
      sendJson(INSTALL_API, "GET")
        .then((answer) => {
          if (!isCurrent) return;

          setInstall(answer.install);
          setProjects(answer.projects);

          if (answer.install?.status === "running") sawRunning.current = true;
          else if (isRunning) onChanged(answer.install?.dir ?? "");
        })
        .catch(() => isCurrent && setProjects([]));

    load();

    const timer = isRunning && setInterval(load, CHECK_INTERVAL);

    return () => {
      isCurrent = false;
      clearInterval(timer);
    };
  }, [progress, isRunning]);

  // What still needs its packages comes first.
  const project =
    projects.find(({ dir }) => dir === chosen) ??
    projects.find(({ isInstalled }) => !isInstalled) ??
    projects[0];

  const open = (name) => {
    setPanel((now) => (now === name ? null : name));
    setAdded(null);
    setProblem(null);
  };

  const add = async (source) => {
    setIsAdding(true);
    setAdded(null);
    setProblem(null);

    try {
      const result = await importProject(source);

      setAdded(result);
      setChosen(result.dir);
      setPanel(null);
      setLink("");
      onChanged(result.dir);
    } catch (error) {
      setProblem(error.message);
    } finally {
      setIsAdding(false);
    }
  };

  const start = async () => {
    setProblem(null);

    try {
      const { dir, steps } = project;
      const answer = await sendJson(
        INSTALL_API,
        "POST",
        { dir, steps },
        "The packages were not installed",
      );

      sawRunning.current = true;
      setInstall(answer.install);
      setPanel(null);
      setAdded(null);
    } catch (error) {
      setProblem(error.message);
    }
  };

  const stop = () =>
    sendJson(INSTALL_API, "DELETE", undefined, "It was not stopped").catch(
      (error) => setProblem(error.message),
    );

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {children}

        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={panel === "add"}
          onClick={() => open("add")}
        >
          <FolderPlusIcon />
          Add project
        </Button>

        {project && !isRunning && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-expanded={panel === "install"}
            onClick={() => open("install")}
          >
            <PackageIcon />
            Install packages
          </Button>
        )}
      </div>

      {panel === "add" && (
        <form
          className={PANEL}
          onSubmit={(event) => {
            event.preventDefault();
            add({ link });
          }}
        >
          <p className="m-0">
            Copies a project into a new folder inside the folder for commands.
            Nothing of it runs yet.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              dir="ltr"
              required
              aria-label="Link to a public GitHub repository"
              placeholder="https://github.com/owner/project"
              value={link}
              disabled={isAdding}
              onChange={(event) => setLink(event.target.value)}
              className={`${INPUT} min-w-48 flex-1`}
            />

            <Button type="submit" size="sm" disabled={isAdding}>
              <DownloadIcon />
              {isAdding ? "Adding…" : "Get from GitHub"}
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isAdding}
              onClick={() => fileRef.current.click()}
            >
              Choose a ZIP
            </Button>
          </div>

          <input
            ref={fileRef}
            type="file"
            accept=".zip,application/zip"
            hidden
            aria-label="ZIP of a project"
            onChange={(event) => {
              const [file] = event.target.files;

              event.target.value = "";
              if (file) add({ file });
            }}
          />
        </form>
      )}

      {panel === "install" && project && !isRunning && (
        <div className={PANEL}>
          {projects.length > 1 && (
            <select
              aria-label="Where to install"
              className="h-8 max-w-64 rounded-md border border-border bg-background px-2 text-xs text-foreground"
              value={project.dir}
              onChange={(event) => setChosen(event.target.value)}
            >
              {projects.map(({ dir, isInstalled }) => (
                <option key={dir} value={dir}>
                  {dir || "The whole folder"}
                  {isInstalled ? " (installed)" : ""}
                </option>
              ))}
            </select>
          )}

          <p className="m-0">
            Runs this in <bdi>{nameOf(project.dir)}</bdi>:
          </p>

          <pre className="m-0 font-mono text-foreground">
            {project.steps.join("\n")}
          </pre>

          <p className="m-0">
            This runs code of the project and its packages, with internet. It
            can read, change and send anything in{" "}
            {project.dir ? "this project" : "the whole folder"}, such as
            passwords in a .env file, but reaches nothing else on this computer.
          </p>

          <div className="flex gap-2">
            <Button type="button" size="sm" onClick={start}>
              Install
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPanel(null)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      {isRunning && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg bg-muted/40 px-3 py-1.5"
        >
          <PackageIcon className="size-4 shrink-0" />

          <span className="min-w-0 flex-1 truncate">
            Installing in <bdi>{nameOf(install.dir)}</bdi>. This can take some
            minutes. {install.output.trim().split("\n").at(-1)}
          </span>

          <Button type="button" size="sm" variant="outline" onClick={stop}>
            <SquareIcon className="fill-current" />
            Stop
          </Button>
        </div>
      )}

      {!isRunning && sawRunning.current && install && !panel && (
        <div role={install.status === "failed" ? "alert" : "status"}>
          <p
            className={`m-0 ${install.status === "failed" ? "text-destructive" : ""}`}
          >
            {install.status === "done" &&
              `Installed in ${nameOf(install.dir)}.`}
            {install.status === "stopped" &&
              `Installing in ${nameOf(install.dir)} was stopped.`}
            {install.status === "failed" &&
              `Installing in ${nameOf(install.dir)} failed. ${install.problem}`}
          </p>

          {install.status === "failed" && install.output && (
            <pre
              dir="auto"
              className="m-0 mt-1 max-h-40 overflow-auto rounded-md bg-muted/40 p-2 font-mono whitespace-pre-wrap wrap-anywhere"
            >
              {install.output}
            </pre>
          )}
        </div>
      )}

      {added && (
        <p role="status" dir="auto" className="m-0 wrap-anywhere">
          {addedText(added)}
          {projects.some(
            ({ dir, isInstalled }) => dir === added.dir && !isInstalled,
          ) && " Press Install packages next."}
        </p>
      )}

      {problem && (
        <p role="alert" className="m-0 text-destructive">
          {problem}
        </p>
      )}
    </>
  );
}
