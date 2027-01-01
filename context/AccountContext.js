import { createContext } from "react";

/*
 * { user, isAdmin, waiting, refresh, signOut, ... }, from
 * components/account/AccountGate.js. waiting: how many people an admin
 * has to approve.
 *
 * roles: see rolesOf in lib/roles/roles.js.
 *
 * lockAfter, lockNow, refreshEverywhere: the screen lock, in minutes or 0,
 * and asking for changes of it in every tab.
 *
 * kept: an object for what has to be there again after the screen was
 * locked, when the whole app is taken off the page: { drafts, openChats }.
 */
const AccountContext = createContext(null);

export default AccountContext;
