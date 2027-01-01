import { createServer } from "node:http2";
import { connect } from "node:net";
import { Duplex } from "node:stream";

/*
 * Internet for a container that has no network. What runs in it talks to a
 * proxy on its own localhost. INSIDE passes each of these connections out
 * through the input and output of the container, and openRelay hands them
 * to filterProxy.js, which only reaches the internet.
 *
 * The normal network of Docker is not used: in it a package could reach
 * this computer, such as its database, and the local network.
 *
 * HTTP/2 only keeps the connections apart. Nobody else sees it.
 */
const PORT = 3128;

const MAX_CONNECTIONS = 200;

/*
 * Runs in the container, with the command as its argument. The container
 * ends with the command, after the time, and when this app is gone: then
 * its end of the input closes.
 */
export const INSIDE = `
const { spawn } = require("child_process"), { connect } = require("http2"), { createServer } = require("net"), { Duplex } = require("stream");
const [seconds, command] = process.argv.slice(1);
const leave = (code) => process.exit(code);
setTimeout(leave, seconds * 1000, 124);
process.stdin.on("close", () => leave(1));
const session = connect("http://relay", { createConnection: () => Duplex.from({ readable: process.stdin, writable: process.stdout }) });
session.on("error", () => leave(1));
session.on("close", () => leave(1));
createServer((socket) => {
  const stream = session.request({ ":method": "POST" }, { endStream: false });
  socket.on("error", () => stream.close());
  stream.on("error", () => socket.destroy());
  stream.on("close", () => socket.destroy());
  socket.pipe(stream).pipe(socket);
}).listen(${PORT}, "127.0.0.1", () => {
  spawn("/bin/sh", ["-c", command], { stdio: ["ignore", 2, 2] })
    .on("error", () => leave(1))
    .on("close", (code) => leave(code ?? 1));
});
`;

const PROXY = `http://127.0.0.1:${PORT}`;

// npm, pnpm, yarn, corepack and Node.js each look at other names.
export const PROXY_ENV = [
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "http_proxy",
  "https_proxy",
  "npm_config_proxy",
  "npm_config_https_proxy",
]
  .map((name) => `--env=${name}=${PROXY}`)
  .concat("--env=NODE_USE_ENV_PROXY=1");

// Server only. Connects the streams of a container to the proxy at url.
export function openRelay({ stdin, stdout }, url) {
  const { hostname, port } = new URL(url);
  const server = createServer({
    settings: { maxConcurrentStreams: MAX_CONNECTIONS },
  });

  server.on("sessionError", () => {});

  server.on("stream", (stream) => {
    stream.respond({ ":status": 200 });

    const socket = connect({ host: hostname, port: Number(port) });

    stream.on("error", () => socket.destroy());
    stream.on("close", () => socket.destroy());
    socket.on("error", () => stream.close());
    socket.on("close", () => stream.end());
    stream.pipe(socket).pipe(stream);
  });

  const pipe = Duplex.from({ readable: stdout, writable: stdin });

  pipe.on("error", () => {});
  server.emit("connection", pipe);
}
