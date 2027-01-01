// What a name from a ZIP or a link may be on this computer. No disk here.

// Windows gives these to devices, with any ending.
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

const MAX_PATH = 400;

/*
 * Made again by installing, or of no use here. What .git holds can run
 * programs when someone uses git in the folder.
 */
const LEFT_OUT = [".git", "node_modules", "__macosx", ".ds_store"];

/*
 * The parts of a path in a ZIP, as { parts }, or { isLeftOut } with the
 * name that is the reason, { isInvalid } when this computer can't have it,
 * or { isOutside } when it leads out of the folder.
 */
export function readPath(name) {
  // Some Windows programs write \ into a ZIP.
  const path = name.replaceAll("\\", "/");
  const parts = path.split("/").filter((part) => part && part !== ".");

  if (path.startsWith("/") || /^[a-z]:/i.test(path) || parts.includes("..")) {
    return { isOutside: true };
  }

  const reason = parts.find((part) => LEFT_OUT.includes(part.toLowerCase()));

  if (reason) return { isLeftOut: reason };

  const isInvalid =
    !parts.length ||
    path.length > MAX_PATH ||
    parts.some(
      (part) =>
        // Windows drops dots and spaces at the end, so "x." is "x".
        /[\u0000-\u001f<>:"|?*]|[. ]$/.test(part) || DEVICE.test(part),
    );

  return isInvalid ? { isInvalid: true } : { parts };
}

// The name of the folder for a project.
export function folderName(text) {
  const name = String(text ?? "")
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-")
    .replace(/^[.-]+/, "")
    .slice(0, 60)
    .replace(/[.-]+$/, "");

  return !name || DEVICE.test(name) || name.toLowerCase() === "node_modules"
    ? "project"
    : name;
}

const LINK_PROBLEM =
  "Write the address of a public GitHub repository, such as https://github.com/owner/project";

/*
 * A link to a repository, as { name, url }, where url is its ZIP, or
 * { problem }. Only GitHub: with a ZIP, no git is needed, and nothing in
 * the repository can make git run a program or open another address.
 */
export function readRepositoryLink(text) {
  const typed = String(text ?? "").trim();

  let link;

  try {
    link = new URL(/^(www\.)?github\.com\//i.test(typed) ? `https://${typed}` : typed);
  } catch {
    return { problem: LINK_PROBLEM };
  }

  const [owner, repository = "", kind, ...rest] = link.pathname
    .split("/")
    .filter(Boolean);

  const name = repository.replace(/\.git$/i, "");
  const branch = kind === "tree" ? rest.join("/") : "";

  const isRepository =
    link.protocol === "https:" &&
    /^(www\.)?github\.com$/.test(link.hostname) &&
    !link.port &&
    !link.username &&
    !link.password &&
    /^[\w-]+$/.test(owner ?? "") &&
    /^[\w.-]+$/.test(name) &&
    !/^\.+$/.test(name) &&
    (!kind || branch);

  if (!isRepository) return { problem: LINK_PROBLEM };

  return {
    name,
    url: `https://codeload.github.com/${owner}/${name}/zip/${branch || "HEAD"}`,
  };
}
