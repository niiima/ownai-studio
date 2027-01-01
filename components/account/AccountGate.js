import { useCallback, useEffect, useMemo, useState } from "react";

import Head from "next/head";

import ConnectionProblem from "../ConnectionProblem";
import AccountContext from "../../context/AccountContext";
import { sendJson } from "../../lib/sendJson";

import SignIn from "./SignIn";
import WaitingForApproval from "./WaitingForApproval";

// An account can be approved, blocked or signed out meanwhile.
const CHECK_EVERY = 60 * 1000;
const CHECK_WAITING_EVERY = 5 * 1000;

/*
 * Shows the app only to someone who is signed in and approved. The
 * server checks that too, for every request, see lib/auth/withUser.js.
 */
export default function AccountGate({ children }) {
  // What /api/auth/me answers, or null until it has.
  const [account, setAccount] = useState(null);
  const [problem, setProblem] = useState(null);

  const refresh = useCallback(async () => {
    try {
      const response = await sendJson(
        "/api/auth/me",
        "GET",
        undefined,
        "Your account was not loaded"
      ).catch((cause) => {
        // fetch itself fails with a TypeError.
        throw cause instanceof TypeError
          ? Object.assign(new Error("The app is not answering.", { cause }), {
              code: "app_unavailable",
            })
          : cause;
      });

      setAccount(response);
      setProblem(null);
    } catch (error) {
      // The app shows its own connection problems once it is open.
      setProblem(error);
    }
  }, []);

  const isPending = account?.user?.status === "pending";

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const timer = setInterval(
      refresh,
      isPending || problem ? CHECK_WAITING_EVERY : CHECK_EVERY
    );

    window.addEventListener("focus", refresh);

    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh, isPending, problem]);

  const signOut = useCallback(async () => {
    await sendJson("/api/auth/sign-out", "POST", undefined, "Signing out failed");
    await refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({
      user: account?.user,
      isAdmin: account?.user?.role === "admin",
      waiting: account?.waiting || 0,
      canRunCommands: Boolean(account?.canRunCommands),
      refresh,
      signOut,
    }),
    [account, refresh, signOut]
  );

  if (account?.user?.status === "active") {
    return (
      <AccountContext.Provider value={value}>
        {/* Another person starts with nothing of the one before. */}
        <div key={account.user._id} className="contents">
          {children}
        </div>
      </AccountContext.Provider>
    );
  }

  return (
    <>
      <Head>
        <title>OwnAI Studio</title>
      </Head>

      {problem ? (
        <ConnectionProblem problem={problem} onRetry={refresh} />
      ) : isPending ? (
        <WaitingForApproval user={account.user} onSignOut={signOut} />
      ) : (
        account && (
          <SignIn
            needsSetup={account.needsSetup}
            isLocal={account.isLocal}
            onDone={refresh}
          />
        )
      )}
    </>
  );
}
