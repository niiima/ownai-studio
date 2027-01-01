import { getDocumentProxy } from "unpdf";

import { countFileTokens } from "../chat/countTokens.js";
import { MAX_TEXT_LENGTH } from "./fileRules.js";
import { pageText } from "./pdfLines.js";
import { scannedPages } from "./scannedPages.js";

const CUT_NOTE = "\n\n[The rest of this file was left out.]";

const isPdf = (bytes) =>
  bytes.subarray(0, 1024).includes(Buffer.from("%PDF-"));

// Some PDFs keep Arabic and Persian letters in their drawn forms.
const plainLetters = (text) =>
  text.replace(/[\uFB50-\uFDFF\uFE70-\uFEFC]+/g, (letters) =>
    letters.normalize("NFKC")
  );

async function readPdf(bytes) {
  let pdf;

  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes));
  } catch (error) {
    return {
      problem:
        error?.name === "PasswordException"
          ? "This PDF needs a password. Save a copy without one first."
          : "This PDF is damaged or can't be read.",
    };
  }

  try {
    const pages = pdf.numPages;
    const texts = [];
    let length = 0;

    // Page by page, because a long book does not fit anyway.
    for (let number = 1; number <= pages; number += 1) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();

      const text = plainLetters(pageText(items)).trim();

      texts.push(text);
      length += text.length;

      if (length > MAX_TEXT_LENGTH) break;
    }

    const scanned = scannedPages(texts);

    // Nothing but scans, so there is no text to put notes in.
    if (!texts.some(Boolean)) return { text: "", pages, scanned };

    return {
      text: texts
        .map((text, index) => text || `[Page ${index + 1} has no text.]`)
        .join("\n\n"),
      pages,
      scanned,
    };
  } catch {
    return { problem: "This PDF is damaged or can't be read." };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

function readPlainText(bytes) {
  const isUtf16 =
    (bytes[0] === 0xff && bytes[1] === 0xfe) ||
    (bytes[0] === 0xfe && bytes[1] === 0xff);

  const encoding = !isUtf16
    ? "utf-8"
    : bytes[0] === 0xff
      ? "utf-16le"
      : "utf-16be";

  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);

    if (!text.includes("\0")) {
      return text.trim() ? { text } : { problem: "This file is empty." };
    }
  } catch {
    // Not text.
  }

  return {
    problem:
      "Only images, PDFs and text files can be sent. Save a document as PDF first.",
  };
}

/*
 * Server only. bytes: a Buffer with a PDF or a text file. Returns
 * { text, tokens, pages, scanned } or { problem }. scanned: the pages
 * of a PDF that are better read as images, see scannedPages.js. When
 * all of it is scanned, the text can be empty.
 */
export async function extractText(bytes) {
  const { problem, text, pages = null, scanned = [] } = isPdf(bytes)
    ? await readPdf(bytes)
    : readPlainText(bytes);

  if (problem) return { problem };

  const kept =
    text.length > MAX_TEXT_LENGTH
      ? text.slice(0, MAX_TEXT_LENGTH) + CUT_NOTE
      : text;

  return { text: kept, tokens: countFileTokens(kept), pages, scanned };
}
