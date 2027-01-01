import { createContext } from "react";

/*
 * { user, isAdmin, waiting, refresh, signOut }, from
 * components/account/AccountGate.js. waiting: how many people an admin
 * has to approve.
 */
const AccountContext = createContext(null);

export default AccountContext;
