import { useContext, useState } from "react";

import { Button } from "@/components/ui/button";

import AccountContext from "../../context/AccountContext";
import useAction from "../../hooks/useAction";
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
} from "../../lib/auth/rules";
import { sendJson } from "../../lib/sendJson";

import { INPUT } from "./ModelSettings";

// Who is signed in, signing out, and a new password.
export default function AccountSettings() {
  const { user, isAdmin, signOut } = useContext(AccountContext);

  const [isChanging, setIsChanging] = useState(false);
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [isChanged, setIsChanged] = useState(false);
  const { busy, error, run } = useAction("AccountSettings:");

  const change = (event) => {
    event.preventDefault();

    run(async () => {
      await sendJson(
        "/api/auth/password",
        "POST",
        { current, password },
        "The password was not changed"
      );

      setCurrent("");
      setPassword("");
      setIsChanging(false);
      setIsChanged(true);
    });
  };

  return (
    <section className="flex flex-col gap-2 border-b border-border pb-4">
      <h3 className="m-0 text-xs font-bold">Account</h3>

      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <div dir="auto" className="truncate text-left font-medium">
            {user.name}
          </div>
          <div className="text-muted-foreground">
            {isAdmin ? "Admin" : "User"}
          </div>
        </div>

        {!isChanging && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setIsChanging(true);
              setIsChanged(false);
            }}
          >
            Change password
          </Button>
        )}

        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => run(signOut)}
        >
          Sign out
        </Button>
      </div>

      {isChanging && (
        <form className="flex flex-col gap-2" onSubmit={change}>
          <input
            type="text"
            hidden
            readOnly
            autoComplete="username"
            value={user.name}
          />

          <label className="flex flex-col gap-1 font-medium">
            Current password
            <input
              type="password"
              required
              autoFocus
              autoComplete="current-password"
              maxLength={MAX_PASSWORD_LENGTH}
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
              className={INPUT}
            />
          </label>

          <label className="flex flex-col gap-1 font-medium">
            New password
            <input
              type="password"
              required
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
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
              onClick={() => setIsChanging(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              Save password
            </Button>
          </div>
        </form>
      )}

      {isChanged && (
        <p role="status" className="m-0 text-muted-foreground">
          Your password was changed. Other browsers were signed out.
        </p>
      )}

      {error && (
        <p role="alert" className="m-0 text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
