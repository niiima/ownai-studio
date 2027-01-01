/*
 * Pictures that an image model of the model server makes, asked for with
 * "/image" and a description. Used in the browser and on the server.
 *
 * The message is saved as it was written. So trying again, editing and
 * regenerating work as for any other message.
 */
const REQUEST = /^\/image(?:\s+([\s\S]*))?$/i;

// What is asked for, "" when nothing is yet, or null for another message.
export function readPictureRequest(text) {
  const match = REQUEST.exec(String(text ?? "").trim());

  return match ? (match[1] ?? "").trim() : null;
}

// Multiples of 16, and about a million pixels: what image models know.
const SIZES = {
  "1:1": [1024, 1024],
  "16:9": [1344, 768],
  "9:16": [768, 1344],
  "4:3": [1152, 864],
  "3:4": [864, 1152],
  "3:2": [1248, 832],
  "2:3": [832, 1248],
};

const SHAPE = /(?<![\d:])(16:9|9:16|4:3|3:4|3:2|2:3|1:1)(?![\d:])/;

/*
 * "a castle, 16:9" as { prompt: "a castle", size: "1344x768" }. The shape
 * is taken out, or the model could write it in the picture.
 */
export function readShape(text) {
  const shape = SHAPE.exec(text)?.[1];

  return {
    prompt: shape
      ? text
          .replace(SHAPE, " ")
          .replace(/\s+/g, " ")
          .replace(/^[\s,]+|[\s,]+$/g, "")
      : text,
    size: SIZES[shape || "1:1"].join("x"),
  };
}

/*
 * The size for a changed picture: the shape of the picture itself, in
 * multiples of 16, and not larger than what image models know.
 */
export function sizeLike(width, height) {
  const scale = Math.min(1, Math.sqrt(1024 ** 2 / (width * height)));

  return [width, height]
    .map((side) => Math.max(256, Math.round((side * scale) / 16) * 16))
    .join("x");
}

// An image as large as this takes about this many tokens, as in
// lib/files/shrinkImage.js.
export const imageTokens = (width, height) =>
  Math.ceil((width * height) / 1024);

// The name of a picture, for when it is downloaded.
export function pictureName(prompt, type) {
  const words = prompt
    .replace(/[\\/:*?"<>|\p{C}\s]+/gu, " ")
    .trim()
    .slice(0, 60)
    .trim()
    .replace(/\.+$/, "");

  return `${words || "picture"}.${type === "image/jpeg" ? "jpg" : "png"}`;
}

const modelOf = ({ id, label }) => ({
  key: id,
  name: String(label || id).slice(0, 80),
});

/*
 * The image models in a reply of /v1/models: { create, edit }, each a
 * list of { key, name }. edit: those that change a picture. Only a server
 * that tells what its models make has any.
 */
export function readPictureModels(reply) {
  const makers = (Array.isArray(reply?.data) ? reply.data : []).filter(
    (model) =>
      typeof model?.id === "string" &&
      !model.helper &&
      model.architecture?.output_modalities?.includes("image"),
  );

  const takesImage = (model) =>
    Boolean(model.architecture.input_modalities?.includes("image"));

  return {
    create: makers.filter((model) => !takesImage(model)).map(modelOf),
    edit: makers.filter(takesImage).map(modelOf),
  };
}

/*
 * What an image server from the settings offers: { models, isPlain }.
 * reply: of its /v1/models, or null when it gave none. settings: { model,
 * canEdit }.
 *
 * Most image servers don't tell what their models make (isPlain). Then it
 * is the model of the settings, or else the first of the list. Such a
 * server can also list a chat model, so no other one is offered.
 */
export function readImageServer(reply, { model = "", canEdit = false }) {
  const told = readPictureModels(reply);

  if (canMakePictures(told)) {
    const only = (models) => {
      const wanted = models.filter(({ key }) => key === model);

      return wanted.length ? wanted : models;
    };

    return {
      models: { create: only(told.create), edit: only(told.edit) },
      isPlain: false,
    };
  }

  const id = model || readModelIds(reply)[0] || "";
  const models = [{ key: id, name: id.slice(0, 80) || "the image server" }];

  return { models: { create: models, edit: canEdit ? models : [] }, isPlain: true };
}

export const readModelIds = (reply) =>
  (Array.isArray(reply?.data) ? reply.data : [])
    .map((model) => model?.id)
    .filter((id) => typeof id === "string" && id);

export const NO_PICTURES = { create: [], edit: [] };

export const canMakePictures = ({ create, edit }) =>
  Boolean(create.length || edit.length);

/*
 * Why "/image" can't be done with these files of the message and these
 * models, or null. Files that are still being read have no kind.
 */
export function pictureProblem(files, { create, edit }) {
  if (files.some(({ kind }) => kind && kind !== "image")) {
    return "An image model can't read text files. Send only an image with /image.";
  }

  if (files.length > 1) {
    return "An image model changes one image at a time. Send only one with /image.";
  }

  if (files.length && !edit.length) {
    return "There is no image model that changes images. Remove the image to make a new picture.";
  }

  if (!files.length && !create.length) {
    return edit.length
      ? "The image model can only change images. Add one to your message."
      : "There is no image model yet. An admin can add an image server in Settings.";
  }

  return null;
}

// The model for the job. chosen: ids that the person prefers.
export function pictureModel(files, { create, edit }, chosen) {
  const models = files.length ? edit : create;
  const wanted = Array.isArray(chosen) ? chosen : [];

  return models.find(({ key }) => wanted.includes(key)) || models[0];
}
