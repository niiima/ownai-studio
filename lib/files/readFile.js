import { responseError } from "../responseError";

import { MAX_FILES, MAX_FILE_SIZE } from "./fileRules";
import { pdfPages } from "./pdfPages";
import { shrinkImage } from "./shrinkImage";

// An SVG is a text file: canvas and llama.cpp cannot be relied on for it.
export const isImage = ({ type }) =>
  type.startsWith("image/") && type !== "image/svg+xml";

const pagesText = (count) => (count === 1 ? "1 page" : `${count} pages`);

/*
 * The text of a PDF with scanned pages, and images of these. A model
 * that can't see gets the text, if there is any.
 */
async function readScan(file, { text, scanned, room, seesImages }) {
  const { name } = file;

  // What a scanner app writes on each page is not worth a file.
  const texts = text.text && scanned.length < text.pages ? [text] : [];

  const isTextOnly = Boolean(text.text) && !(await seesImages());

  let images;
  let left;

  try {
    ({ images, left } = await pdfPages(
      file,
      scanned,
      // One is enough to know that there is something to see.
      isTextOnly ? 1 : room - texts.length
    ));
  } catch {
    if (text.text) {
      return {
        files: [text],
        note: `${name}: its scanned pages can't be opened, so only its text was added.`,
      };
    }

    throw new Error(`${name}: This PDF is damaged or can't be read.`);
  }

  if (isTextOnly) {
    return {
      files: [text],
      note: images.length
        ? `${name}: This model can't see images, so it only gets the text, without the scanned pages. To send them too, choose a model that can, and add the file again.`
        : null,
    };
  }

  const files = [
    ...(images.length || !text.text ? texts : [text]),
    ...images.map(({ page, ...image }) => ({
      kind: "image",
      name: `${name}, page ${page}`,
      ...image,
    })),
  ];

  if (!files.length) {
    throw new Error(
      left
        ? `${name}: There is no room for its pages. A message can have up to ${MAX_FILES} files.`
        : `${name}: There is nothing on its pages.`
    );
  }

  return {
    files,
    note: left
      ? `${name}: ${pagesText(left)} did not fit. A message can have up to ${MAX_FILES} files, and each scanned page is one. Send the rest as a smaller PDF in your next message.`
      : null,
  };
}

/*
 * Browser only. Turns a chosen file into what a message saves, see
 * fileRules.js. Throws an error with a message for the person.
 *
 * room: how many files the message can still take, with this one.
 * seesImages: an async function, whether the model can see images.
 *
 * Returns { files, note }. A scanned PDF becomes one image for each
 * page. note: what the person should know about it, or null.
 */
export async function readFile(file, { room, seesImages }) {
  const { name } = file;

  if (file.size > MAX_FILE_SIZE) {
    throw new Error(
      `${name} is larger than ${MAX_FILE_SIZE / 1024 / 1024} MB.`
    );
  }

  if (isImage(file)) {
    try {
      const image = await shrinkImage(file);

      return { files: [{ kind: "image", name, ...image }], note: null };
    } catch {
      throw new Error(
        `${name} can't be opened as an image. Save it as JPEG or PNG first.`
      );
    }
  }

  let response;

  try {
    response = await fetch("/api/files", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: file,
    });
  } catch {
    throw new Error(`${name} can't be read. Is the app still running?`);
  }

  if (!response.ok) {
    const { message } = await responseError(response, "It can't be read.");

    throw new Error(`${name}: ${message}`);
  }

  const { text, tokens, pages, scanned } = await response.json();
  const read = { kind: "text", name, text, tokens, pages };

  return scanned.length
    ? readScan(file, { text: read, scanned, room, seesImages })
    : { files: [read], note: null };
}
