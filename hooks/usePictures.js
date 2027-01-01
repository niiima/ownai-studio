import { useEffect, useState } from "react";

import { NO_PICTURES } from "../lib/images/pictures";

// By model. A message box is made anew for every chat, and the button
// must not come in late each time.
const known = new Map();

const CHANGED = "picture-models-changed";

// After the image server was changed in the settings.
export function forgetPictureModels() {
  known.clear();
  window.dispatchEvent(new Event(CHANGED));
}

const STORAGE_KEY = "pictureModels";

// The image models that were chosen in this browser: { create, edit }.
function readChosen() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
}

// Their ids, for a request.
export const chosenPictureModels = () => Object.values(readChosen());

/*
 * The image models for a chat with this model, see
 * lib/images/pictures.js. Returns { models, chosen, choose(kind, key) }.
 * kind is "create" or "edit".
 */
export default function usePictures(modelKey) {
  const [models, setModels] = useState(known.get(modelKey) || NO_PICTURES);
  const [chosen, setChosen] = useState([]);

  useEffect(() => setChosen(chosenPictureModels()), []);

  // Counts the changes, to ask again.
  const [changes, setChanges] = useState(0);

  useEffect(() => {
    const change = () => setChanges((count) => count + 1);

    window.addEventListener(CHANGED, change);
    return () => window.removeEventListener(CHANGED, change);
  }, []);

  useEffect(() => {
    let isCurrent = true;

    setModels(known.get(modelKey) || NO_PICTURES);

    if (!modelKey) return;

    fetch(`/api/pictures?model=${encodeURIComponent(modelKey)}`)
      .then((response) => response.json())
      .then((data) => {
        if (!data.models) return;

        known.set(modelKey, data.models);
        if (isCurrent) setModels(data.models);
      })
      // Then there is no button, and sending "/image" shows what is wrong.
      .catch(() => {});

    return () => {
      isCurrent = false;
    };
  }, [modelKey, changes]);

  const choose = (kind, key) => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...readChosen(), [kind]: key }),
      );
    } catch {
      // Then it is the first one again after a reload.
    }

    setChosen((previous) => [
      key,
      ...previous.filter(
        (item) => !models[kind].some((model) => model.key === item),
      ),
    ]);
  };

  return { models, chosen, choose };
}
