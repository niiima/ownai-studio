import { useContext, useState } from "react";

import { Button } from "@/components/ui/button";

import AccountContext from "../../context/AccountContext";
import useAction from "../../hooks/useAction";
import {
  ABOUT,
  MAX_ROLE_NAME,
  MAX_ROLE_TEXT,
} from "../../lib/roles/roles";
import { sendJson } from "../../lib/sendJson";

import { INPUT } from "./ModelSettings";

const NEW = "new";
const EMPTY = { name: "", text: "" };

// The texts of the roles, and the one that every chat gets.
export default function RoleSettings() {
  const { roles, refresh } = useContext(AccountContext);

  const [key, setKey] = useState(ABOUT);

  // What was typed, or null while nothing is changed.
  const [draft, setDraft] = useState(null);
  const { busy, error, run } = useAction("RoleSettings:");

  const saved = roles.find((role) => role.key === key);
  const shown = draft || saved || EMPTY;

  const change = (fields) => setDraft({ name: shown.name, text: shown.text, ...fields });

  const pick = (next) => {
    if (draft && !window.confirm("Drop the changes that you did not save?")) return;

    setKey(next);
    setDraft(null);
  };

  const save = () =>
    run(async () => {
      const answer = await sendJson(
        "/api/roles",
        "PUT",
        { ...(saved && { key }), name: shown.name, text: shown.text },
        "The role was not saved"
      );

      await refresh();
      setKey(answer.key);
      setDraft(null);
    });

  const remove = () => {
    const question = saved.isBuiltIn
      ? `Replace your text of "${saved.name}" with the original one?`
      : `Delete the role "${saved.name}"? Chats that use it will have no role.`;

    if (!window.confirm(question)) return;

    run(async () => {
      await sendJson(
        `/api/roles?key=${encodeURIComponent(key)}`,
        "DELETE",
        undefined,
        "The role was not changed"
      );

      await refresh();
      if (!saved.isBuiltIn) setKey(ABOUT);
      setDraft(null);
    });
  };

  return (
    <form
      className="flex flex-col gap-2 border-b border-border pb-4"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <h3 className="m-0 text-xs font-bold">Roles</h3>

      <p className="m-0 text-xs text-muted-foreground">
        What the model is told before a chat starts. Choose a chat&apos;s role
        in its AI settings. The text of &quot;Every chat&quot; is always sent,
        and the app adds whether commands are on.
      </p>

      <label htmlFor="role" className="text-xs font-medium">
        Role
      </label>
      <select
        id="role"
        value={saved ? key : NEW}
        disabled={busy}
        onChange={(event) => pick(event.target.value)}
        className={INPUT}
      >
        {roles.map((role) => (
          <option key={role.key} value={role.key}>
            {role.name}
            {role.isBuiltIn && role.isChanged ? " (changed)" : ""}
          </option>
        ))}
        <option value={NEW}>New role…</option>
      </select>

      {key !== ABOUT && (
        <>
          <label htmlFor="role-name" className="text-xs font-medium">
            Name
          </label>
          <input
            id="role-name"
            type="text"
            dir="auto"
            required
            maxLength={MAX_ROLE_NAME}
            value={shown.name}
            onChange={(event) => change({ name: event.target.value })}
            className={INPUT}
          />
        </>
      )}

      <label htmlFor="role-text" className="text-xs font-medium">
        Text
      </label>
      <textarea
        id="role-text"
        dir="auto"
        rows={8}
        required={key !== ABOUT}
        maxLength={MAX_ROLE_TEXT}
        value={shown.text}
        onChange={(event) => change({ text: event.target.value })}
        className={`${INPUT} chat-scroll h-auto resize-y py-2 leading-relaxed`}
      />

      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !draft}>
          {saved ? "Save" : "Add"}
        </Button>

        {saved?.isChanged && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={remove}
          >
            {saved.isBuiltIn ? "Use the original" : "Delete"}
          </Button>
        )}
      </div>

      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
