/*
 * Server only. What is different when the app runs in Docker. Both
 * settings come from docker-compose.yml, and without them nothing here
 * has an effect.
 */
import { readFileSync } from "node:fs";

export const isInDocker = () => Boolean(process.env.PUBLISHED_ON);

export const isLoopback = (address = "") =>
  /^(::1|(::ffff:)?127\.\d+\.\d+\.\d+)$/i.test(address.trim());

// The default gateway in the text of /proc/net/route, or null.
export function gatewayOf(routes) {
  for (const line of routes.split("\n")) {
    const [, destination, gateway] = line.trim().split(/\s+/);

    if (destination === "00000000" && /^[\dA-F]{8}$/i.test(gateway)) {
      // The bytes are in reverse order.
      return gateway
        .match(/../g)
        .reverse()
        .map((byte) => parseInt(byte, 16))
        .join(".");
    }
  }

  return null;
}

let gateway;

function dockerGateway() {
  if (gateway === undefined) {
    try {
      gateway = gatewayOf(readFileSync("/proc/net/route", "utf8"));
    } catch {
      gateway = null;
    }
  }

  return gateway;
}

/*
 * Whether an address is how Docker passes on the requests of this
 * computer. Those of other computers look the same, so this is only true
 * when Docker takes none of them: PUBLISHED_ON is then 127.0.0.1.
 */
export function isDockerHost(
  address = "",
  { publishedOn = process.env.PUBLISHED_ON, gatewayAddress } = {}
) {
  if (!publishedOn || !isLoopback(publishedOn)) return false;

  const own = gatewayAddress ?? dockerGateway();

  return Boolean(own) && address.trim().replace(/^::ffff:/i, "") === own;
}

/*
 * The address to connect to for a server the person calls localhost. In
 * a container that is the container, and HOST_COMPUTER is the name of the
 * computer itself.
 */
export function fromHere(url, host = process.env.HOST_COMPUTER) {
  if (!url || !host) return url;

  return url.replace(
    /^(https?:\/\/)(localhost|127\.\d+\.\d+\.\d+|\[::1\])(?=[:/]|$)/i,
    `$1${host}`
  );
}
