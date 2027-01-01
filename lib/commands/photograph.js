import { openBrowser } from "../web/browser.js";
import { startFilterProxy } from "../web/filterProxy.js";

const LOAD_TIMEOUT = 15 * 1000;

// For pages that are drawn with JavaScript.
const SETTLE_TIMEOUT = 3000;
const DRAW_TIME = 400;

// For everything together, also a page that never stops working.
const TIMEOUT = 40 * 1000;

const WINDOWS = {
  computer: { viewport: { width: 1280, height: 800 } },
  phone: {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  },
};

// Of a long page, the beginning.
const MAX_HEIGHT = 1600;

const MAX_MESSAGES = 20;
const MAX_MESSAGE_LENGTH = 300;

const JPEG = { type: "jpeg", quality: 88 };

/*
 * Runs work(page) in a browser of its own, hidden, that reaches only the
 * address of a preview, or nothing. What the model wrote runs in it, so
 * the browser keeps its sandbox, and nothing is left after it.
 */
async function withPage({ origin, ...options }, work, signal) {
  signal?.throwIfAborted();

  const allowed = origin && new URL(origin);

  const proxy = await startFilterProxy({
    resolveHost: async (host, port) => {
      if (host !== allowed?.hostname || port !== Number(allowed.port)) {
        throw new Error("Only the preview can be opened");
      }

      return "127.0.0.1";
    },
  });

  let browser;
  let timer;
  let stop;

  const ended = new Promise((_, reject) => {
    stop = () => reject(signal.reason);
    timer = setTimeout(
      () => reject(new Error("The page took too long.")),
      TIMEOUT,
    );
  });

  ended.catch(() => {});
  signal?.addEventListener("abort", stop, { once: true });

  try {
    browser = await openBrowser(proxy, { chromiumSandbox: true });
    signal?.throwIfAborted();

    const run = async () => {
      const context = await browser.newContext({
        acceptDownloads: false,
        serviceWorkers: "block",
        ...options,
      });

      return work(await context.newPage());
    };

    return await Promise.race([ended, run()]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
    await browser?.close().catch(() => {});
    proxy.close();
  }
}

// What went wrong in a page, for the model.
function collectProblems(page) {
  const messages = [];

  const add = (text) => {
    if (messages.length < MAX_MESSAGES) {
      messages.push(text.slice(0, MAX_MESSAGE_LENGTH));
    }
  };

  page.on("console", (message) => {
    // Browsers ask for this icon by themselves.
    if (message.location().url?.endsWith("/favicon.ico")) return;

    if (["error", "warning"].includes(message.type())) {
      add(`Console ${message.type()}: ${message.text()}`);
    }
  });

  page.on("pageerror", (error) => add(`Error in the page: ${error.message}`));

  page.on("requestfailed", (request) =>
    add(`Not loaded: ${request.url().slice(0, 200)}`),
  );

  return messages;
}

/*
 * Server only. A screenshot of a page of a preview, as
 * { type, data, width, height, messages }, or { problem, messages }.
 */
export function photographPage(url, { isPhone }, signal) {
  const window = WINDOWS[isPhone ? "phone" : "computer"];
  const { origin } = new URL(url);

  return withPage(
    { origin, ...window },
    async (page) => {
      const messages = collectProblems(page);

      try {
        const response = await page.goto(url, {
          waitUntil: "load",
          timeout: LOAD_TIMEOUT,
        });

        if (response && !response.ok()) {
          messages.unshift(`The page answered with HTTP ${response.status()}.`);
        }
      } catch (error) {
        // A page that still loads something can be looked at already.
        if (error.name !== "TimeoutError") {
          return { problem: "The page could not be opened.", messages };
        }

        messages.unshift("The page was still loading after 15 seconds.");
      }

      await page
        .waitForLoadState("networkidle", { timeout: SETTLE_TIMEOUT })
        .catch(() => {});
      await page.waitForTimeout(DRAW_TIME);

      const length = await page.evaluate(
        () => document.documentElement?.scrollHeight || 0,
      );

      const { width } = window.viewport;
      const height = Math.min(
        MAX_HEIGHT,
        Math.max(window.viewport.height, length),
      );

      const data = await page.screenshot({
        ...JPEG,
        fullPage: true,
        clip: { x: 0, y: 0, width, height },
      });

      if (length > height) {
        messages.unshift(
          `The page is ${length} pixels long. The picture shows the first ${height}.`,
        );
      }

      return { type: "image/jpeg", data, width, height, messages };
    },
    signal,
  );
}

/*
 * Server only. Makes a JPEG of a picture that a browser can show, in a page
 * without scripts that reaches nothing. Returns null when it can't.
 */
export function convertPicture(data, type, maxSide, signal) {
  return withPage(
    {
      javaScriptEnabled: false,
      viewport: { width: maxSide, height: maxSide },
    },
    async (page) => {
      await page.setContent(
        `<body style="margin:0;background:#fff"><img style="display:block" src="data:${type};base64,${data.toString("base64")}">`,
        { waitUntil: "load" },
      );

      const size = await page.evaluate((side) => {
        const image = document.querySelector("img");
        const { naturalWidth, naturalHeight } = image;
        const scale = Math.min(1, side / Math.max(naturalWidth, naturalHeight));

        if (!naturalWidth || !naturalHeight) return null;

        const width = Math.max(1, Math.round(naturalWidth * scale));
        const height = Math.max(1, Math.round(naturalHeight * scale));

        image.style.width = `${width}px`;
        image.style.height = `${height}px`;

        return { width, height };
      }, maxSide);

      if (!size) return null;

      const picture = await page.screenshot({
        ...JPEG,
        clip: { x: 0, y: 0, ...size },
      });

      return { type: "image/jpeg", data: picture, ...size };
    },
    signal,
  );
}
