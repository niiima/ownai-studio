import { useContext, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

import AccountContext from "../../context/AccountContext";
import useAction from "../../hooks/useAction";
import { sendJson } from "../../lib/sendJson";

import { INPUT } from "./ModelSettings";

// For admins: whether the model may ask to run commands, and where.
export default function CommandSettings() {
  const { refresh } = useContext(AccountContext);

  // { enabled, folder, image, defaultImage }, or null until loaded.
  const [commands, setCommands] = useState(null);
  const [check, setCheck] = useState(null);
  const { busy, error, run } = useAction("CommandSettings:");

  const change = (fields) => setCommands((now) => ({ ...now, ...fields }));

  const checkDocker = async () =>
    setCheck(
      await sendJson(
        "/api/commands/check",
        "GET",
        undefined,
        "Docker was not checked"
      )
    );

  useEffect(() => {
    run(async () => {
      const settings = await sendJson(
        "/api/settings",
        "GET",
        undefined,
        "The settings were not loaded"
      );

      setCommands(settings.commands);

      if (settings.commands.enabled) await checkDocker();
    });
  }, [run]);

  const save = (enabled) =>
    run(async () => {
      const { folder, image } = commands;

      setCheck(null);

      const settings = await sendJson(
        "/api/settings",
        "PUT",
        { commands: { enabled, folder, image } },
        "The setting was not saved"
      );

      setCommands(settings.commands);
      await refresh();

      if (enabled) await checkDocker();
    });

  if (!commands) return null;

  return (
    <form
      className="flex flex-col gap-2 border-b border-border pb-4"
      onSubmit={(event) => {
        event.preventDefault();
        save(true);
      }}
    >
      <h3 className="m-0 text-sm font-semibold">Commands</h3>

      <p className="m-0 text-xs text-muted-foreground">
        Lets the model ask to run commands, in chats where an admin turns this
        on. Each one waits until you approve it. It runs in a Docker container
        without internet, and can read, change and delete everything in this
        folder, but nothing else on the computer.
      </p>

      <label htmlFor="commands-folder" className="text-xs font-medium">
        Folder
      </label>
      <input
        id="commands-folder"
        type="text"
        dir="ltr"
        required
        value={commands.folder}
        placeholder="D:\work\my-project"
        onChange={(event) => change({ folder: event.target.value })}
        className={INPUT}
      />

      <label htmlFor="commands-image" className="text-xs font-medium">
        Docker image
      </label>
      <input
        id="commands-image"
        type="text"
        dir="ltr"
        value={commands.image}
        placeholder={commands.defaultImage}
        onChange={(event) => change({ image: event.target.value })}
        className={INPUT}
      />

      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          {commands.enabled ? "Save" : "Turn on"}
        </Button>

        {commands.enabled && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => save(false)}
          >
            Turn off
          </Button>
        )}
      </div>

      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}

      {commands.enabled && check && (
        <p
          role="status"
          className={`m-0 text-xs wrap-anywhere ${check.problem ? "text-destructive" : "text-muted-foreground"}`}
        >
          {check.problem || "On. Docker is ready."}
        </p>
      )}
    </form>
  );
}
