import { Button } from "@/components/ui/button";

import useAction from "../../hooks/useAction";

import AccountPage from "./AccountPage";

export default function WaitingForApproval({ user, onSignOut }) {
  const { busy, error, run } = useAction("WaitingForApproval:");

  return (
    <AccountPage title="Waiting for approval">
      <p role="status" className="m-0 text-sm text-muted-foreground">
        An admin has to approve <bdi>{user.name}</bdi> under Settings, Users.
        This page opens the app as soon as that is done.
      </p>

      {error && (
        <p role="alert" className="m-0 text-sm text-destructive">
          {error}
        </p>
      )}

      <Button
        type="button"
        variant="secondary"
        disabled={busy}
        onClick={() => run(onSignOut)}
      >
        Sign out
      </Button>
    </AccountPage>
  );
}
