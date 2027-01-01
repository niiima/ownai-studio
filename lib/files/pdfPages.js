import { drawJpeg } from "./shrinkImage";

/*
 * Browser only, where a canvas is at hand. Turns pages of a PDF into
 * images, as shrinkImage does with a photo. Empty ones, such as the
 * backs of scanned sheets, are left out.
 *
 * numbers: the pages, from 1. max: how many images there may be.
 * Returns { images: [{ page, data, tokens }], left }. left: how many
 * pages were not looked at.
 */
export async function pdfPages(file, numbers, max) {
  const { getDocumentProxy, registerImageDecoders } = await import("unpdf");

  // Fax and JBIG2 scans come out empty without these.
  registerImageDecoders();

  const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));

  const images = [];
  let done = 0;

  try {
    while (done < numbers.length && images.length < max) {
      const number = numbers[done];
      const page = await pdf.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });

      const image = await drawJpeg(
        width,
        height,
        (context, scale) =>
          page.render({
            canvas: context.canvas,
            canvasContext: context,
            viewport: page.getViewport({ scale }),
          }).promise,
        // A page has no pixels of its own, so it can be drawn larger.
        { canGrow: true, skipEmpty: true }
      );

      // A scan can be large.
      page.cleanup();

      if (image) images.push({ page: number, ...image });

      done += 1;
    }
  } finally {
    await pdf.loadingTask.destroy();
  }

  return { images, left: numbers.length - done };
}
