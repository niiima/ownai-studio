import { useCallback, useState } from "react";

/*
 * For a form or button that asks the server for something:
 * { busy, error, run }, where run(action) sets the other two. It returns
 * whether the action succeeded.
 */
export default function useAction(where) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = useCallback(
    async (action) => {
      setBusy(true);
      setError("");

      try {
        await action();
        return true;
      } catch (problem) {
        // The person reads it on the page. console.error would cover the
        // page in "next dev".
        console.warn(where, problem.message);
        setError(problem.message);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [where]
  );

  return { busy, error, run };
}
