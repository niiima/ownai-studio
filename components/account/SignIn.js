import { useState } from "react";

import { Button } from "@/components/ui/button";

import useAction from "../../hooks/useAction";
import {
  MAX_PASSWORD_LENGTH,
  MAX_USER_NAME_LENGTH,
  MIN_PASSWORD_LENGTH,
} from "../../lib/auth/rules";
import { sendJson } from "../../lib/sendJson";

import AccountPage from "./AccountPage";

export const INPUT =
  "h-9 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm font-normal outline-none focus-visible:border-ring";

export const LINK =
  "self-start border-0 bg-transparent p-0 text-sm text-muted-foreground underline";

/*
 * Signs in, or asks for an account. needsSetup: nobody has an account
 * yet, and the first one is the admin. isLocal: on the computer that
 * runs the app, the only place where that one can be made.
 */
export default function SignIn({ needsSetup, isLocal, onDone }) {
  const [isNew, setIsNew] = useState(false);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, run } = useAction("SignIn:");

  const isSignUp = needsSetup || isNew;

  if (needsSetup && !isLocal) {
    return (
      <AccountPage title="Not set up yet">
        <p className="m-0 text-sm text-muted-foreground">
          Open the app on the computer that runs it, and make the first
          account there. Then ask for your own here.
        </p>
      </AccountPage>
    );
  }

  const submit = (event) => {
    event.preventDefault();

    run(async () => {
      await sendJson(
        isSignUp ? "/api/auth/sign-up" : "/api/auth/sign-in",
        "POST",
        { name, password },
        isSignUp ? "The account was not made" : "Signing in failed"
      );

      await onDone();
    });
  };

  return (
    <AccountPage
      title={
        needsSetup
          ? "Set up OwnAI Studio"
          : isNew
            ? "Ask for an account"
            : "Sign in"
      }
    >
      {isSignUp && (
        <p className="m-0 text-sm text-muted-foreground">
          {needsSetup
            ? "This first account is the admin. It gets the chats that are already here, and decides who else may use the app."
            : "An admin has to approve it before you can use the app."}
        </p>
      )}

      <form className="flex flex-col gap-3" onSubmit={submit}>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Name
          <input
            type="text"
            dir="auto"
            required
            autoFocus
            autoComplete="username"
            maxLength={MAX_USER_NAME_LENGTH}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={INPUT}
          />
        </label>

        <label className="flex flex-col gap-1 text-sm font-medium">
          Password
          <input
            type="password"
            required
            autoComplete={isSignUp ? "new-password" : "current-password"}
            minLength={isSignUp ? MIN_PASSWORD_LENGTH : undefined}
            maxLength={MAX_PASSWORD_LENGTH}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className={INPUT}
          />
          {isSignUp && (
            <span className="text-xs font-normal text-muted-foreground">
              At least {MIN_PASSWORD_LENGTH} characters.
            </span>
          )}
        </label>

        {error && (
          <p role="alert" className="m-0 text-sm text-destructive">
            {error}
          </p>
        )}

        <Button type="submit" disabled={busy}>
          {needsSetup
            ? "Create the admin account"
            : isNew
              ? "Ask for an account"
              : "Sign in"}
        </Button>
      </form>

      {!needsSetup && (
        <button
          type="button"
          className={LINK}
          onClick={() => setIsNew(!isNew)}
        >
          {isNew ? "I have an account" : "I don't have an account"}
        </button>
      )}
    </AccountPage>
  );
}
