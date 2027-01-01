import { useEffect, useState } from "react";

// Gives {} when it is not known: sending the message shows what is wrong.
export async function fetchVision(modelKey) {
  try {
    const response = await fetch(
      `/api/vision?model=${encodeURIComponent(modelKey)}`
    );

    return (await response.json()).vision || {};
  } catch {
    return {};
  }
}

/*
 * Which models can see images, see lib/llama/vision.js. Asked only
 * while there are images to send, and again for another model.
 */
export default function useVision(hasImages, modelKey) {
  const [vision, setVision] = useState({});

  useEffect(() => {
    if (!hasImages) return;

    let isCurrent = true;

    fetchVision(modelKey).then((found) => {
      if (isCurrent) setVision(found);
    });

    return () => {
      isCurrent = false;
    };
  }, [hasImages, modelKey]);

  return vision;
}
