import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

import { forgetPictureModels } from "../../hooks/usePictures";
import { responseError } from "../../lib/responseError";

import { INPUT } from "./ModelSettings";

const EMPTY = { url: "", model: "", canEdit: false };

const send = (url, method, body) =>
  fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

/*
 * The server that makes pictures, when it is not the model server. For
 * admins. Mounted only while open.
 */
export default function PictureSettings() {
  const [fields, setFields] = useState(EMPTY);
  const [saved, setSaved] = useState(EMPTY);

  // { ids, tells } of the server, after saving.
  const [found, setFound] = useState(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (action) => {
    setBusy(true);
    setError("");

    try {
      await action();
    } catch (problem) {
      // See ModelSettings.
      console.warn("PictureSettings:", problem.message);
      setError(problem.message);
    }

    setBusy(false);
  };

  const show = async (response) => {
    if (!response.ok) {
      throw await responseError(response, "The setting was not saved");
    }

    const { pictures } = await response.json();

    setFields(pictures);
    setSaved(pictures);

    return pictures;
  };

  useEffect(() => {
    run(async () => show(await fetch("/api/settings")));
  }, []);

  const save = () =>
    run(async () => {
      setFound(null);

      const { url } = await show(
        await send("/api/settings", "PUT", { pictures: fields }),
      );

      forgetPictureModels();

      if (!url) return;

      // It is saved also when the server is off at the moment.
      const response = await send("/api/pictures/check", "POST", {
        address: url,
      });

      if (!response.ok) {
        const { message } = await responseError(
          response,
          "The image server was not reached",
        );

        throw new Error(`Saved, but: ${message}`);
      }

      setFound(await response.json());
    });

  const change = (more) => setFields({ ...fields, ...more });

  const isSame = Object.keys(EMPTY).every((name) => fields[name] === saved[name]);
  const model = saved.model || found?.ids[0];

  return (
    <form
      className="flex flex-col gap-2 border-t border-border pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <h3 className="m-0 text-xs font-bold">Pictures</h3>

      <label className="flex flex-col gap-1.5 font-medium">
        Image server
        <input
          type="text"
          value={fields.url}
          onChange={(event) => change({ url: event.target.value })}
          placeholder="Address or port, such as 127.0.0.1:8090"
          className={INPUT}
        />
      </label>

      <p className="m-0 text-muted-foreground">
        A server that makes pictures, such as sd-server of
        stable-diffusion.cpp. See Make pictures in README.md. Empty uses the
        image models of your model server, if it has any.
      </p>

      {fields.url.trim() && (
        <>
          <label className="flex flex-col gap-1.5 font-medium">
            Image model (optional)
            <input
              type="text"
              list="image-models"
              value={fields.model}
              onChange={(event) => change({ model: event.target.value })}
              placeholder="Empty for the first of the server"
              className={INPUT}
            />
          </label>

          <datalist id="image-models">
            {found?.ids.map((id) => (
              <option key={id} value={id} />
            ))}
          </datalist>

          {!found?.tells && (
            <label className="flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                checked={fields.canEdit}
                onChange={(event) => change({ canEdit: event.target.checked })}
              />
              This model can also change images
            </label>
          )}
        </>
      )}

      <Button
        type="submit"
        size="sm"
        className="self-end"
        disabled={busy || (isSame && !saved.url)}
      >
        {isSame && saved.url ? "Check" : "Save"}
      </Button>

      {found && isSame && (
        <p role="status" className="m-0 text-muted-foreground wrap-anywhere">
          {model
            ? `The image server answers. Pictures are made with ${model}.`
            : "The image server answers, but lists no model. Write its name above if it needs one."}
        </p>
      )}

      {error && (
        <p role="alert" className="m-0 text-destructive wrap-anywhere">
          {error}
        </p>
      )}
    </form>
  );
}
