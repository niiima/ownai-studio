import { fromHere } from "../docker.js";

const TIMEOUT = 12000;

const MAX_RESULTS = 6;

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

// The text of a small piece of HTML.
export function plainText(html = "") {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x?[\da-f]+|\w+);/gi, (whole, name) => {
      if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? whole;

      const code = /^#x/i.test(name)
        ? parseInt(name.slice(2), 16)
        : Number(name.slice(1));

      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    })
    .replace(/\s+/g, " ")
    .trim();
}

async function getJson(name, url, signal, headers = {}) {
  let response;

  try {
    response = await fetch(url, {
      headers: { Accept: "application/json", ...headers },
      signal: AbortSignal.any(
        [signal, AbortSignal.timeout(TIMEOUT)].filter(Boolean)
      ),
    });
  } catch (error) {
    if (signal?.aborted) throw error;

    throw new Error(`${name} could not be reached.`);
  }

  if (!response.ok) {
    throw new Error(
      [401, 403, 422].includes(response.status)
        ? `${name} refused the search (${response.status}). Check its settings in .env.`
        : `${name} could not search (${response.status}).`
    );
  }

  return response.json().catch(() => {
    throw new Error(`${name} sent an answer that is not JSON.`);
  });
}

const query = (values) => new URLSearchParams(values).toString();

async function searchBrave(text, signal) {
  const { web } = await getJson(
    "Brave Search",
    `https://api.search.brave.com/res/v1/web/search?${query({
      q: text.slice(0, 400),
      count: MAX_RESULTS,
    })}`,
    signal,
    { "X-Subscription-Token": process.env.BRAVE_SEARCH_API_KEY }
  );

  return (web?.results || []).map(({ title, url, description, age }) => ({
    title,
    url,
    text: [age, description].filter(Boolean).join(": "),
  }));
}

async function searchSearxng(text, signal) {
  const { results } = await getJson(
    "SearXNG",
    `${fromHere(process.env.SEARXNG_URL).replace(/\/+$/, "")}/search?${query({
      q: text,
      format: "json",
    })}`,
    signal
  );

  return (results || []).map(({ title, url, content }) => ({
    title,
    url,
    text: content,
  }));
}

// "fa" and "ar" for text in their letters, otherwise "en".
export function wikipediaLanguage(text) {
  if (/[پچژگکی]/.test(text)) return "fa";

  return /[\u0600-\u06ff]/.test(text) ? "ar" : "en";
}

async function searchWikipedia(text, signal) {
  const site = `https://${wikipediaLanguage(text)}.wikipedia.org`;

  const { query: found } = await getJson(
    "Wikipedia",
    `${site}/w/api.php?${query({
      action: "query",
      list: "search",
      srsearch: text.slice(0, 300),
      srlimit: 5,
      format: "json",
    })}`,
    signal
  );

  return (found?.search || []).map(({ title, snippet }) => ({
    title: `${title} (Wikipedia)`,
    url: `${site}/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`,
    text: snippet,
  }));
}

async function searchStackOverflow(text, signal) {
  const { items } = await getJson(
    "Stack Overflow",
    `https://api.stackexchange.com/2.3/search/advanced?${query({
      q: text,
      site: "stackoverflow",
      sort: "relevance",
      order: "desc",
      pagesize: 3,
    })}`,
    signal
  );

  return (items || []).map(({ title, link, tags, answer_count }) => ({
    title: `${title} (Stack Overflow)`,
    url: link,
    text: `${answer_count} answers. ${(tags || []).join(", ")}`,
  }));
}

// These two need no key. One of them is enough.
async function searchWithoutKey(text, signal) {
  const found = await Promise.allSettled([
    searchWikipedia(text, signal),
    ...(wikipediaLanguage(text) === "en"
      ? [searchStackOverflow(text, signal)]
      : []),
  ]);

  signal?.throwIfAborted();

  if (found.every(({ status }) => status === "rejected")) {
    throw found[0].reason;
  }

  return found.flatMap(({ value }) => value || []);
}

function engine() {
  if (process.env.BRAVE_SEARCH_API_KEY) {
    return { name: "Brave Search", run: searchBrave };
  }

  if (process.env.SEARXNG_URL) return { name: "SearXNG", run: searchSearxng };

  return {
    name: "Wikipedia and Stack Overflow",
    run: searchWithoutKey,
    isLimited: true,
  };
}

/*
 * Server only. Returns { engine, isLimited, results }, each result with
 * title, url and text. isLimited: not the whole web, because no search
 * service is set up in .env.
 */
export async function searchWeb(text, signal) {
  const { name, run, isLimited = false } = engine();
  const seen = new Set();

  const results = (await run(text, signal))
    .filter(({ url }) => {
      if (!/^https?:\/\//.test(url) || seen.has(url)) return false;

      seen.add(url);

      return true;
    })
    .slice(0, isLimited ? 8 : MAX_RESULTS)
    .map(({ title, url, text: about }) => ({
      title: plainText(title) || url,
      url,
      text: plainText(about ?? "").slice(0, 400),
    }));

  return { engine: name, isLimited, results };
}
