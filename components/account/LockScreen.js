import { useState } from "react";

import { Button } from "@/components/ui/button";

import useAction from "../../hooks/useAction";
import { MAX_PIN_LENGTH, readPin } from "../../lib/auth/lock";
import { MAX_PASSWORD_LENGTH } from "../../lib/auth/rules";
import { sendJson } from "../../lib/sendJson";

import AccountPage from "./AccountPage";
import { INPUT, LINK } from "./SignIn";

/*
 * In place of the app, until the person is back. isPinBlocked: there
 * were too many wrong PINs, and only the account password unlocks.
 */
export default function LockScreen({ user, isPinBlocked, onUnlock, onSignOut }) {
  const [isPassword, setIsPassword] = useState(false);
  const [secret, setSecret] = useState("");
  const [isBlocked, setIsBlocked] = useState(isPinBlocked);
  const { busy, error, run } = useAction("LockScreen:");

  const usesPassword = isPassword || isBlocked;

  const submit = (event) => {
    event.preventDefault();

    run(async () => {
      try {
        await sendJson(
          "/api/auth/unlock",
          "POST",
          usesPassword ? { password: secret } : { pin: secret },
          "The screen was not unlocked"
        );
      } catch (problem) {
        setSecret("");
        if (problem.code === "pin_blocked") setIsBlocked(true);
        throw problem;
      }

      await onUnlock();
    });
  };

  return (
    <AccountPage title="Locked">
      <p className="m-0 text-sm text-muted-foreground">
        Signed in as <bdi className="font-semibold">{user.name}</bdi>. Your
        running answers continue.
      </p>

      <form className="flex flex-col gap-3" onSubmit={submit}>
        <input
          type="text"
          hidden
          readOnly
          autoComplete="username"
          value={user.name}
        />

        <label className="flex flex-col gap-1 text-sm font-medium">
          {usesPassword ? "Account password" : "PIN"}
          <input
            // Another box, so that the browser does not mix them up.
            key={String(usesPassword)}
            type="password"
            required
            autoFocus
            inputMode={usesPassword ? undefined : "numeric"}
            autoComplete={usesPassword ? "current-password" : "off"}
            maxLength={usesPassword ? MAX_PASSWORD_LENGTH : MAX_PIN_LENGTH}
            value={secret}
            onChange={({ target }) =>
              setSecret(usesPassword ? target.value : readPin(target.value))
            }
            className={INPUT}
          />
        </label>

        {error ? (
          <p role="alert" className="m-0 text-sm text-destructive">
            {error}
          </p>
        ) : (
          isBlocked && (
            <p className="m-0 text-sm text-muted-foreground">
              There were too many wrong PINs.
            </p>
          )
        )}

        <Button type="submit" disabled={busy}>
          Unlock
        </Button>
      </form>

      <div className="flex justify-between gap-4">
        {isBlocked ? (
          <span />
        ) : (
          <button
            type="button"
            className={LINK}
            onClick={() => {
              setIsPassword(!isPassword);
              setSecret("");
            }}
          >
            {isPassword ? "Use the PIN" : "Use your account password"}
          </button>
        )}

        <button
          type="button"
          className={LINK}
          disabled={busy}
          onClick={() => run(onSignOut)}
        >
          Sign out
        </button>
      </div>
    </AccountPage>
  );
}
