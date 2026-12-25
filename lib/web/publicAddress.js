import { BlockList, isIP } from "node:net";
import { networkInterfaces } from "node:os";

const PRIVATE_IPV4 = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  // Multicast and reserved.
  ["224.0.0.0", 3],
];

// Inside the public range, but they can carry a private IPv4 address.
const PRIVATE_IPV6 = [
  ["2001::", 32],
  ["2001:db8::", 32],
  ["2002::", 16],
];

const notPublic = new BlockList();
const publicIPv6 = new BlockList();

PRIVATE_IPV4.forEach(([net, bits]) => notPublic.addSubnet(net, bits, "ipv4"));
PRIVATE_IPV6.forEach(([net, bits]) => notPublic.addSubnet(net, bits, "ipv6"));
publicIPv6.addSubnet("2000::", 3, "ipv6");

// Devices at home can have public IPv6 addresses, next to our own.
function isOnOwnNetwork(address, family, interfaces) {
  const own = new BlockList();

  for (const item of Object.values(interfaces).flat()) {
    if (item.family !== (family === "ipv6" ? "IPv6" : "IPv4")) continue;

    if (family === "ipv6") {
      own.addSubnet(item.address.split("%")[0], 64, family);
    } else {
      own.addAddress(item.address, family);
    }
  }

  return own.check(address, family);
}

/*
 * Server only. Whether an IP address is on the internet, and not this
 * computer, the local network or a reserved range.
 */
export function isPublicAddress(address, interfaces = networkInterfaces()) {
  const version = isIP(address);

  if (!version) return false;

  const family = version === 6 ? "ipv6" : "ipv4";

  if (family === "ipv6" && !publicIPv6.check(address, family)) return false;

  return (
    !notPublic.check(address, family) &&
    !isOnOwnNetwork(address, family, interfaces)
  );
}
