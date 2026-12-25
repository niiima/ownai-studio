// The steps with this one added, or in place of its earlier version.
export function putStep(steps = [], step) {
  return steps.some(({ id }) => id === step.id)
    ? steps.map((item) => (item.id === step.id ? step : item))
    : [...steps, step];
}

export function siteOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

const count = (number, one, many) => `${number} ${number === 1 ? one : many}`;

// One line about all steps: the running one, or what was done.
export function summarize(steps) {
  const running = steps.findLast(({ status }) => status === "running");

  if (running?.kind === "search") return `Searching for “${running.query}”…`;
  if (running) return `Reading ${siteOf(running.url)}…`;

  const searches = steps.filter(({ kind }) => kind === "search").length;
  const pages = steps.filter(
    ({ kind, status }) => kind === "read" && status === "done"
  ).length;

  const done = [
    searches && count(searches, "search", "searches"),
    pages && count(pages, "page read", "pages read"),
  ].filter(Boolean);

  return done.length ? `Web: ${done.join(", ")}` : "No page could be read";
}
