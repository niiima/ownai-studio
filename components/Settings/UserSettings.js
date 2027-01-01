import { useCallback, useContext, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

import AccountContext from "../../context/AccountContext";
import useAction from "../../hooks/useAction";
import { sendJson } from "../../lib/sendJson";

const STATUS = { pending: "Waiting for approval", blocked: "Blocked" };

const describe = ({ status, role }) =>
  STATUS[status] || (role === "admin" ? "Admin" : "User");

// [action, label], see changeUser in lib/auth/accounts.js
function actionsFor({ status, role }) {
  if (status === "pending") {
    return [["approve", "Approve"], ["decline", "Decline"]];
  }

  if (status === "blocked") return [["unblock", "Unblock"]];

  return [
    role === "admin" ? ["makeUser", "Make user"] : ["makeAdmin", "Make admin"],
    ["block", "Block"],
  ];
}

// For admins: who may use the app, and whether other computers can.
export default function UserSettings() {
  const { user: self, waiting, refresh } = useContext(AccountContext);

  const [users, setUsers] = useState(null);
  const [networkAccess, setNetworkAccess] = useState(null);
  const [inDocker, setInDocker] = useState(false);
  const { busy, error, run } = useAction("UserSettings:");

  const load = useCallback(
    async () =>
      setUsers(
        (await sendJson("/api/users", "GET", undefined, "The users were not loaded"))
          .users
      ),
    []
  );

  useEffect(() => {
    run(async () => {
      const settings = await sendJson(
        "/api/settings",
        "GET",
        undefined,
        "The settings were not loaded"
      );

      setNetworkAccess(settings.networkAccess);
      setInDocker(settings.inDocker);
    });
  }, [run]);

  // Also when someone asks for an account while this is open.
  useEffect(() => {
    run(load);
  }, [run, load, waiting]);

  const change = (user, action) =>
    run(async () => {
      try {
        await sendJson(
          `/api/users/${user._id}`,
          "PATCH",
          { action },
          "The user was not changed"
        );
      } finally {
        await Promise.all([load(), refresh()]);
      }
    });

  const allowNetwork = (isAllowed) =>
    run(async () => {
      const settings = await sendJson(
        "/api/settings",
        "PUT",
        { networkAccess: isAllowed },
        "The setting was not saved"
      );

      setNetworkAccess(settings.networkAccess);
    });

  return (
    <section className="flex flex-col gap-2 border-b border-border pb-4">
      <h3 className="m-0 text-xs font-bold">Users</h3>

      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {users?.map((user) => (
          <li key={user._id} className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <div dir="auto" className="truncate text-left font-medium">
                {user.name}
              </div>
              <div className="text-muted-foreground">{describe(user)}</div>
            </div>

            {user._id === self._id ? (
              <span className="text-muted-foreground">You</span>
            ) : (
              actionsFor(user).map(([action, label]) => (
                <Button
                  key={action}
                  type="button"
                  size="sm"
                  variant={action === "approve" ? "default" : "ghost"}
                  disabled={busy}
                  aria-label={`${label}: ${user.name}`}
                  onClick={() => change(user, action)}
                >
                  {label}
                </Button>
              ))
            )}
          </li>
        ))}
      </ul>

      <p className="m-0 text-muted-foreground">
        Each user sees only their own chats and projects.
      </p>

      <label className="mt-1 flex items-start gap-2 font-medium">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={Boolean(networkAccess)}
          disabled={busy || networkAccess === null}
          onChange={(event) => allowNetwork(event.target.checked)}
        />
        Let other computers on your network use the app
      </label>

      {networkAccess && (
        <p className="m-0 text-muted-foreground">
          {inDocker ? (
            <>
              Also add <code>APP_ADDRESS=0.0.0.0</code> to the .env file, and
              run <code>docker compose up -d</code> again.
            </>
          ) : (
            <>
              Also start the app with <code>npm run start:network</code>, or{" "}
              <code>npm run dev:network</code> while developing.
            </>
          )}{" "}
          Use this only on a network you trust: passwords and chats are not
          encrypted on the way.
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
