import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import Head from "next/head";

import ConnectionProblem from "../ConnectionProblem";
import AccountContext from "../../context/AccountContext";
import useScreenLock from "../../hooks/useScreenLock";
import { rolesOf } from "../../lib/roles/roles";
import { sendJson } from "../../lib/sendJson";

import LockScreen from "./LockScreen";
import SignIn from "./SignIn";
import WaitingForApproval from "./WaitingForApproval";

// An account can be approved, blocked or signed out meanwhile.
const CHECK_EVERY = 60 * 1000;
const CHECK_WAITING_EVERY = 5 * 1000;

/*
 * Shows the app only to someone who is signed in and approved, and not
 * while the screen is locked. The
 * server checks that too, for every request, see lib/auth/withUser.js.
 */
export default function AccountGate({ children }) {
  // What /api/auth/me answers, or null until it has.
  const [account, setAccount] = useState(null);
  const [problem, setProblem] = useState(null);

  // The time of the lock is up, but the server could not be asked.
  const [isHidden, setIsHidden] = useState(false);

  // See AccountContext. Another person starts with nothing of it.
  const kept = useRef({});

  // Only the newest answer counts: one from before unlocking can be late.
  const asked = useRef(0);

  // Returns whether the server answered.
  const refresh = useCallback(async () => {
    const turn = (asked.current += 1);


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

      if (turn !== asked.current) return true;

      if (kept.current.userId !== response.user?._id) {
        kept.current = { userId: response.user?._id, drafts: {}, openChats: [] };
      }

      setAccount({ ...response, receivedAt: Date.now() });
      setProblem(null);
      setIsHidden(false);

      return true;
    } catch (error) {
      if (turn !== asked.current) return true;

      // The app shows its own connection problems once it is open.
      setProblem(error);

      return false;
    }
  }, []);

  const hide = useCallback(() => setIsHidden(true), []);

  const tellTabs = useScreenLock({
    account,
    onCheck: refresh,
    onUnknown: hide,
  });

  const refreshEverywhere = useCallback(async () => {
    tellTabs();
    await refresh();
  }, [tellTabs, refresh]);

  const lockNow = useCallback(async () => {
    await sendJson("/api/auth/lock", "POST", undefined, "The screen was not locked");
    await refreshEverywhere();
  }, [refreshEverywhere]);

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
    await refreshEverywhere();
  }, [refreshEverywhere]);

  const value = useMemo(
    () => ({
      user: account?.user,
      isAdmin: account?.user?.role === "admin",
      waiting: account?.waiting || 0,
      canRunCommands: Boolean(account?.canRunCommands),
      roles: rolesOf(account?.roles),
      refresh,
      signOut,
      lockAfter: account?.lock?.after || 0,
      lockNow,
      refreshEverywhere,
      kept: kept.current,
    }),
    [account, refresh, signOut, lockNow, refreshEverywhere]
  );

  const isLocked = account?.lock?.left === 0;

  if (account?.user?.status === "active" && !isLocked && !isHidden) {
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
      ) : isLocked ? (
        <LockScreen
          user={account.user}
          isPinBlocked={account.lock.isPinBlocked}
          onUnlock={refreshEverywhere}
          onSignOut={signOut}
        />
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
