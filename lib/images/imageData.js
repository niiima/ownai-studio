// What browsers show, models read, and nothing can run in.
export const IMAGE_TYPES = ["image/jpeg", "image/png"];

const DATA_URL = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/;

export const isDataUrl = (value) =>
  typeof value === "string" && DATA_URL.test(value);

// "data:image/png;base64,…" as { type, data }, or null.
export function fromDataUrl(url) {
  const [, type, text] = DATA_URL.exec(url) || [];

  return type ? { type, data: Buffer.from(text, "base64") } : null;
}

export const toDataUrl = ({ type, data }) =>
  `data:${type};base64,${Buffer.from(data).toString("base64")}`;

// Where the browser gets an image of a message, old or new.
export const imageSource = ({ data, imageId }) =>
  data || (imageId ? `/api/images/${imageId}` : null);

/*
 * In place of an image in what the model reads, until it is known which
 * messages fit. Only those images are then loaded, see fillImages.
 */
const REFERENCE = "saved-image:";

export const imageReference = ({ data, imageId }) =>
  data || `${REFERENCE}${imageId}`;

const referenceOf = (part) =>
  part?.type === "image_url" && part.image_url.url.startsWith(REFERENCE)
    ? part.image_url.url.slice(REFERENCE.length)
    : null;

/*
 * Puts the images in messages for the model. load(ids) returns a Map of
 * data URLs by id. One that is gone is only mentioned.
 */
export async function fillImages(messages, load) {
  const parts = messages.flatMap(({ content }) =>
    Array.isArray(content) ? content : [],
  );

  const ids = [...new Set(parts.map(referenceOf).filter(Boolean))];

  if (!ids.length) return messages;

  const urls = await load(ids);

  const fill = (part) => {
    const id = referenceOf(part);

    if (!id) return part;

    return urls.has(id)
      ? { type: "image_url", image_url: { url: urls.get(id) } }
      : { type: "text", text: "[An image that no longer exists.]" };
  };

  return messages.map((message) =>
    Array.isArray(message.content)
      ? { ...message, content: message.content.map(fill) }
      : message,
  );
}
