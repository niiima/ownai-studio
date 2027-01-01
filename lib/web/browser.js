import { isInDocker } from "../docker.js";

import { startFilterProxy } from "./filterProxy.js";

const LOAD_TIMEOUT = 15000;

// For pages that write their text with JavaScript.
const SETTLE_TIMEOUT = 2500;

// For everything together, also a page that never stops working.
const PAGE_TIMEOUT = 25000;

const IDLE_TIMEOUT = 2 * 60 * 1000;

const NOT_LOADED = ["image", "media", "font"];

/*
 * Global, because "next dev" loads this file again after a change:
 * { opening, users, timer }.
 */
const shared = (globalThis.llamaChatBrowser ??= { users: 0 });

/*
 * Server only. Starts the installed browser with all its traffic through
 * proxy, see filterProxy.js, which ends with the browser.
 *
 * The browser keeps its sandbox, because it opens pages from anywhere.
 * playwright-core turns it off unless it is asked for. Not in Docker, whose
 * container does not let a browser make one.
 */
export async function openBrowser(proxy, more) {
  const { chromium } = await import("playwright-core");

  const options = {
    // Also for localhost, which Chromium otherwise reaches directly.
    proxy: { server: proxy.url, bypass: "<-loopback>" },
    args: ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
    chromiumSandbox: !isInDocker(),
    ...more,
  };

  const choices = process.env.WEB_BROWSER_PATH
    ? [{ executablePath: process.env.WEB_BROWSER_PATH }]
    : [{ channel: "chrome" }, { channel: "msedge" }];

  for (const choice of choices) {
    try {
      const browser = await chromium.launch({ ...options, ...choice });

      browser.on("disconnected", () => proxy.close());

      return browser;
    } catch (error) {
      console.warn("browser:", error.message.split("\n")[0]);
    }
  }

  proxy.close();

  throw new Error(
    "No browser was found to open pages with. Install Chrome or Edge, or set WEB_BROWSER_PATH in .env."
  );
}

async function launch() {
  const browser = await openBrowser(await startFilterProxy());

  browser.on("disconnected", () => {
    shared.opening = null;
  });

  return browser;
}

async function withBrowser(work) {
  clearTimeout(shared.timer);
  shared.users += 1;

  try {
    shared.opening ??= launch();

    return await work(await shared.opening);
  } catch (error) {
    // Otherwise it would fail until the app is restarted.
    if (!(await shared.opening?.catch(() => null))) shared.opening = null;

    throw error;
  } finally {
    shared.users -= 1;

    if (!shared.users) {
      shared.timer = setTimeout(closeBrowser, IDLE_TIMEOUT);
      shared.timer.unref();
    }
  }
}

export async function closeBrowser() {
  clearTimeout(shared.timer);

  const browser = await shared.opening?.catch(() => null);

  shared.opening = null;
  await browser?.close();
}

/*
 * Runs inside the page. What a person sees of its main part, without
 * menus. Hidden text is left out, and the links are full addresses.
 */
function readDocument() {
  const lengthOf = (element) => element?.innerText?.trim().length || 0;

  const root =
    [
      ...document.querySelectorAll("main, [role=main], article"),
    ].sort((a, b) => lengthOf(b) - lengthOf(a))[0] || document.body;

  const chosen =
    lengthOf(root) > lengthOf(document.body) / 5 ? root : document.body;

  chosen
    ?.querySelectorAll(
      "nav, aside, footer, form, dialog, [role=navigation], [aria-hidden=true]"
    )
    .forEach((element) => element.style.setProperty("display", "none", "important"));

  return {
    title: document.title,
    text: chosen?.innerText || "",
    links: [...(chosen?.querySelectorAll("a[href]") || [])]
      .map((link) => ({
        title: link.innerText.replace(/\s+/g, " ").trim(),
        url: link.href,
      }))
      .filter(({ title, url }) => title.length > 3 && /^https?:/.test(url))
      .slice(0, 200),
  };
}

function describe(error) {
  const { message } = error;

  if (/Download is starting/.test(message)) {
    return new Error("This is a file, not a page. Only pages can be read.");
  }

  if (/Timeout|timed out/i.test(message)) {
    return new Error("The page took too long to load.");
  }

  if (/net::|NS_ERROR/.test(message)) {
    return new Error("The page could not be reached.");
  }

  return error;
}

/*
 * Server only. Opens a page in a browser without a window, and returns
 * { url, title, text, links } of what it shows. Every page gets a clean
 * profile: no sign-ins and no cookies of other pages.
 *
 * Throws with a reason that can be shown.
 */
export function openPage(url, signal) {
  return withBrowser(async (browser) => {
    const context = await browser.newContext({
      acceptDownloads: false,
      serviceWorkers: "block",
    });

    const close = () => context.close().catch(() => {});
    let timer;

    const tooLate = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("The page took too long to load.")),
        PAGE_TIMEOUT
      );

      signal?.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
    });

    const read = async () => {
      signal?.throwIfAborted();

      await context.route("**/*", (route) =>
        NOT_LOADED.includes(route.request().resourceType())
          ? route.abort()
          : route.continue()
      );

      const page = await context.newPage();

      const response = await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: LOAD_TIMEOUT,
      });

      await page
        .waitForLoadState("networkidle", { timeout: SETTLE_TIMEOUT })
        .catch(() => {});

      const status = response?.status() ?? 200;

      if (status >= 400) {
        throw new Error(
          [401, 403, 429, 503].includes(status)
            ? `The site refused to show this page to the app (${status}).`
            : `The site has no such page (${status}).`
        );
      }

      return { url: page.url(), ...(await page.evaluate(readDocument)) };
    };

    try {
      return await Promise.race([read(), tooLate]);
    } catch (error) {
      throw signal?.aborted ? error : describe(error);
    } finally {
      clearTimeout(timer);
      await close();
    }
  });
}
