// What a request tells about where it comes from. No database here.

export const COOKIE = "ownai_session";

const isLoopback = (address = "") =>
  /^(::1|(::ffff:)?127\.\d+\.\d+\.\d+)$/i.test(address.trim());

/*
 * Whether the request was made on this computer. The address of the
 * connection cannot be faked. The header is read too, because a proxy or
 * a tunnel on this computer passes on requests of others. Next.js fills
 * it in when it is not there. A false one can only make this stricter.
 */
export function isFromThisComputer(req) {
  const forwarded = String(req.headers["x-forwarded-for"] ?? "")
    .split(",")
    .filter((address) => address.trim());

  return (
    isLoopback(req.socket?.remoteAddress) &&
    !req.headers.forwarded &&
    forwarded.every(isLoopback)
  );
}

/*
 * Whether a change was asked for by a page of this app. Browsers name the
 * page in Origin. Another app on this computer, at another port, would
 * otherwise be sent the cookie too.
 */
export function isFromThisApp(req) {
  const { origin, host } = req.headers;

  if (["GET", "HEAD"].includes(req.method) || !origin) return true;

  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export const isHttps = (req) =>
  String(req.headers["x-forwarded-proto"] ?? "").split(",")[0] === "https";

// maxAge in seconds. 0 takes the cookie away.
export const sessionCookie = (token, maxAge, isSecure) =>
  [
    `${COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${maxAge}`,
    ...(isSecure ? ["Secure"] : []),
  ].join("; ");
