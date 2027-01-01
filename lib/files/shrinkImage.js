// The longest side. Enough to read a full page of text in a photo.
const MAX_SIDE = 1280;

// Below this difference between its lightest and darkest point, there
// is nothing to see on a page.
const MIN_CONTRAST = 24;

function isEmpty(context) {
  const { width, height } = context.canvas;
  const { data } = context.getImageData(0, 0, width, height);

  let darkest = 255;
  let lightest = 0;

  for (let index = 0; index < data.length; index += 4) {
    const light = (data[index] + data[index + 1] + data[index + 2]) / 3;

    if (light < darkest) darkest = light;
    if (light > lightest) lightest = light;
  }

  return lightest - darkest < MIN_CONTRAST;
}

/*
 * Browser only. Makes a JPEG with the longest side of MAX_SIDE at most.
 * draw(context, scale) puts the picture on the canvas. canGrow: also
 * makes small ones larger. skipEmpty: gives null for an empty one.
 */
export async function drawJpeg(
  width,
  height,
  draw,
  { canGrow = false, skipEmpty = false } = {}
) {
  const fit = MAX_SIDE / Math.max(width, height);
  const scale = canGrow ? fit : Math.min(1, fit);

  const canvas = document.createElement("canvas");

  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));

  const context = canvas.getContext("2d");

  // JPEG has no transparency, which would become black.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";

  await draw(context, scale);

  if (skipEmpty && isEmpty(context)) return null;

  return {
    data: canvas.toDataURL("image/jpeg", 0.85),
    // One token for 32x32 pixels, as in Qwen. Gemma 4 uses about half.
    tokens: Math.ceil((canvas.width * canvas.height) / 1024),
  };
}

/*
 * Browser only. Makes a JPEG that is small enough to save in a chat
 * and that llama.cpp can read, whatever the browser could open. This
 * also leaves out what a photo says about its place and camera.
 */
export async function shrinkImage(blob) {
  const image = await createImageBitmap(blob);

  try {
    return await drawJpeg(image.width, image.height, (context) => {
      const { width, height } = context.canvas;

      context.drawImage(image, 0, 0, width, height);
    });
  } finally {
    image.close();
  }
}
