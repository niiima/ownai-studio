import { useContext, useState } from "react";

import { Button } from "@/components/ui/button";

import AccountContext from "../../context/AccountContext";
import useAction from "../../hooks/useAction";
import {
  DEFAULT_LOCK_AFTER,
  LOCK_AFTER,
  MAX_PIN_LENGTH,
  MIN_PIN_LENGTH,
  readPin,
} from "../../lib/auth/lock";
import { MAX_PASSWORD_LENGTH } from "../../lib/auth/rules";
import { sendJson } from "../../lib/sendJson";

import { INPUT } from "./ModelSettings";

const save = (method, body) =>
  sendJson("/api/auth/lock", method, body, "The screen lock was not changed");

// A PIN that is asked for after some minutes without use.
export default function LockSettings() {
  const { user, lockAfter, lockNow, refreshEverywhere } =
    useContext(AccountContext);

  // What the form does: "set", "remove" or null while it is closed.
  const [form, setForm] = useState(null);
  const [pin, setPin] = useState("");
  const [password, setPassword] = useState("");
  const [minutes, setMinutes] = useState(DEFAULT_LOCK_AFTER);
  const { busy, error, run } = useAction("LockSettings:");

  const open = (next) => {
    setForm(next);
    setPin("");
    setPassword("");
  };

  const change = (method, body) =>
    run(async () => {
      await save(method, body);
      await refreshEverywhere();
      open(null);
    });

  const submit = (event) => {
    event.preventDefault();

    if (form === "remove") change("DELETE", { password });
    else change("PUT", { password, pin, lockAfter: lockAfter || minutes });
  };

  return (
    <section className="flex flex-col gap-2 border-b border-border pb-4">
      <h3 className="m-0 text-xs font-bold">Screen lock</h3>

      <p className="m-0 text-muted-foreground">
        {lockAfter
          ? "This PIN opens the app again after you were away."
          : "Locks the app when you are away, and asks for a short PIN when you are back."}
      </p>

      {(lockAfter > 0 || form === "set") && (
        <label className="flex items-center justify-between gap-2 font-medium">
          Lock when I am away for
          <select
            value={lockAfter || minutes}
            disabled={busy}
            onChange={({ target }) => {
              const value = Number(target.value);

              if (lockAfter) change("PUT", { lockAfter: value });
              else setMinutes(value);
            }}
            className={`${INPUT} max-w-32`}
          >
            {LOCK_AFTER.map((value) => (
              <option key={value} value={value}>
                {value === 1 ? "1 minute" : `${value} minutes`}
              </option>
            ))}
          </select>
        </label>
      )}

      {form ? (
        <form className="flex flex-col gap-2" onSubmit={submit}>
          <input
            type="text"
            hidden
            readOnly
            autoComplete="username"
            value={user.name}
          />

          {form === "set" && (
            <label className="flex flex-col gap-1 font-medium">
              New PIN
              <input
                type="password"
                required
                autoFocus
                inputMode="numeric"
                autoComplete="off"
                pattern={`[0-9]{${MIN_PIN_LENGTH},${MAX_PIN_LENGTH}}`}
                title={`${MIN_PIN_LENGTH} to ${MAX_PIN_LENGTH} digits`}
                maxLength={MAX_PIN_LENGTH}
                value={pin}
                onChange={(event) => setPin(readPin(event.target.value))}
                className={INPUT}
              />
              <span className="font-normal text-muted-foreground">
                {MIN_PIN_LENGTH} to {MAX_PIN_LENGTH} digits.
              </span>
            </label>
          )}

          <label className="flex flex-col gap-1 font-medium">
            Account password
            <input
              type="password"
              required
              autoFocus={form === "remove"}
              autoComplete="current-password"
              maxLength={MAX_PASSWORD_LENGTH}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={INPUT}
            />
          </label>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => open(null)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              {form === "remove" ? "Turn off the lock" : "Save PIN"}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex justify-end gap-2">
          {lockAfter > 0 && (
            <>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => open("remove")}
              >
                Turn off
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => open("set")}
              >
                Change PIN
              </Button>
            </>
          )}

          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => (lockAfter ? run(lockNow) : open("set"))}
          >
            {lockAfter ? "Lock now" : "Set a PIN"}
          </Button>
        </div>
      )}

      {error && (
        <p role="alert" className="m-0 text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
