import { lookup } from "node:dns/promises";
import { createServer, request } from "node:http";
import { connect } from "node:net";

import { isPublicAddress } from "./publicAddress.js";

const PORTS = [80, 443];

const TIMEOUT = 20000;

// The address to connect to, or an error when it is not allowed.
async function resolve(host, port, isAllowed) {
  if (!PORTS.includes(port)) throw new Error("This port is not allowed");

  const name = host.replace(/^\[|\]$/g, "");
  const found = await lookup(name, { all: true });

  // Not every network has IPv6.
  const [address] = found
    .filter((item) => isAllowed(item.address))
    .sort((a, b) => a.family - b.family);

  if (!address) throw new Error("This address is not on the internet");

  return address.address;
}

/*
 * Server only. A proxy that only lets the browser reach the internet: not
 * this computer and not the local network. Everything the browser loads
 * goes through it, so this also holds for redirects and for what a page
 * loads by itself.
 *
 * It looks the name up and connects to the address it checked, because a
 * second lookup could give another one.
 *
 * Returns { url, close }. The options are for tests.
 */
export async function startFilterProxy({
  isAllowed = isPublicAddress,
  resolveHost = resolve,
} = {}) {
  const sockets = new Set();

  const server = createServer(async (req, res) => {
    const refuse = (status) => {
      if (res.headersSent) return res.destroy();

      res.writeHead(status).end();
    };

    try {
      const url = new URL(req.url);

      if (url.protocol !== "http:") throw new Error("Not HTTP");

      const host = await resolveHost(
        url.hostname,
        Number(url.port) || 80,
        isAllowed
      );

      const headers = { ...req.headers, host: url.host };

      delete headers["proxy-connection"];
      delete headers["proxy-authorization"];

      const forwarded = request(
        {
          host,
          port: Number(url.port) || 80,
          method: req.method,
          path: url.pathname + url.search,
          headers,
          timeout: TIMEOUT,
        },
        (response) => {
          res.writeHead(response.statusCode, response.headers);
          response.on("error", () => res.destroy());
          response.pipe(res);
        }
      );

      forwarded.on("timeout", () => forwarded.destroy(new Error("Timeout")));
      forwarded.on("error", () => refuse(502));
      res.on("close", () => forwarded.destroy());
      req.pipe(forwarded);
    } catch {
      refuse(403);
    }
  });

  // HTTPS: the browser asks for a connection and encrypts it itself.
  server.on("connect", async (req, socket, head) => {
    socket.on("error", () => socket.destroy());

    try {
      const { hostname, port } = new URL(`https://${req.url}`);
      const target = Number(port) || 443;
      const host = await resolveHost(hostname, target, isAllowed);

      if (socket.destroyed) return;

      const remote = connect({ host, port: target }, () => {
        socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        remote.write(head);
        remote.pipe(socket).pipe(remote);
      });

      remote.setTimeout(TIMEOUT, () => remote.destroy());
      remote.on("error", () => socket.destroy());
      remote.on("close", () => socket.destroy());
      socket.on("close", () => remote.destroy());
    } catch {
      socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    }
  });

  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });

  await new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", done);
  });

  // It must not keep the app running.
  server.unref();

  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      sockets.forEach((socket) => socket.destroy());
      server.close();
    },
  };
}
