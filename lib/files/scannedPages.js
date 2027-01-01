// What scanner apps write on a page, and words such as "Page 3 of 10".
const MAX_SCANNER_LENGTH = 50;
const MAX_REPEATED_LENGTH = 20;

/*
 * Which pages of a PDF are probably scans, as numbers from 1. texts:
 * the text of each page. A page counts when it has no text, or only a
 * short one that says it was scanned or that other pages have too,
 * whatever number is in it.
 */
export function scannedPages(texts) {
  const stamps = texts.map((text) => text.replace(/[\p{N}\s]+/gu, ""));
  const counts = new Map();

  for (const stamp of stamps) {
    counts.set(stamp, (counts.get(stamp) || 0) + 1);
  }

  return stamps.flatMap((stamp, index) => {
    const isScan =
      !stamp ||
      (stamp.length <= MAX_SCANNER_LENGTH && /scan/i.test(stamp)) ||
      (stamp.length <= MAX_REPEATED_LENGTH && counts.get(stamp) > 1);

    return isScan ? [index + 1] : [];
  });
}
