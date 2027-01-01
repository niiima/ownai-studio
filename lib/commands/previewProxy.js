import { spawn } from "node:child_process";
import http from "node:http";
import { Duplex } from "node:stream";

import { COOKIE } from "../auth/request.js";

/*
 * The way from the browser into a container without a network: a small
 * program inside it passes one connection on to the port of the app.
 * "localhost", because some apps listen only on ::1.
 */
const CONNECT =
  'const s=require("net").connect(+process.argv[1],"localhost");process.stdin.pipe(s).pipe(process.stdout);s.on("error",()=>process.exit(1));s.on("close",()=>process.exit())';

const connectArguments = (name, port) => [
  "exec",
  "-i",
  name,
  "node",
  "-e",
  CONNECT,
  String(port),
];

function openConnection(name, port) {
  const child = spawn("docker", connectArguments(name, port), {
    stdio: ["pipe", "pipe", "ignore"],
    windowsHide: true,
  });

  const connection = Duplex.from({
    readable: child.stdout,
    writable: child.stdin,
  });

  child.on("error", (error) => connection.destroy(error));
  connection.on("error", () => {});
  connection.on("close", () => child.kill());

  // What http expects of a socket.
  for (const method of ["setKeepAlive", "setNoDelay", "setTimeout", "ref", "unref"]) {
    connection[method] = () => connection;
  }

  return connection;
}

// The sign-in of this app is not for what a model wrote.
export function withoutSignIn(cookies) {
  const kept = String(cookies ?? "")
    .split(";")
    .map((cookie) => cookie.trim())
    .filter((cookie) => cookie && !cookie.startsWith(`${COOKIE}=`));

  return kept.length ? kept.join("; ") : undefined;
}

function headersFor(req, port) {
  const { cookie, ...headers } = req.headers;
  const kept = withoutSignIn(cookie);

  return {
    ...headers,
    host: `localhost:${port}`,
    ...(kept ? { cookie: kept } : {}),
  };
}

/*
 * Server only. Serves the app in a container on this computer only.
 * Returns { url, close }.
 *
 * host: a name of its own that ends in .localhost. Browsers keep the
 * cookies of OwnAI Studio away from it, and a page that does not know the
 * name can't read the preview.
 */
export async function openProxy({ name, port, host, connect = openConnection }) {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 8 });

  agent.createConnection = () => connect(name, port);

  const isForUs = (req) =>
    String(req.headers.host ?? "").replace(/:\d+$/, "") === host;

  const server = http.createServer((req, res) => {
    if (!isForUs(req)) {
      res.writeHead(403, { "Content-Type": "text/plain" });

      return res.end("Open the preview from OwnAI Studio.");
    }

    const inner = http.request(
      {
        agent,
        method: req.method,
        path: req.url,
        headers: headersFor(req, port),
      },
      (answer) => {
        res.writeHead(answer.statusCode, answer.rawHeaders);
        answer.pipe(res);
        answer.on("error", () => res.destroy());
      },
    );

    inner.on("error", () => {
      if (res.headersSent) return res.destroy();

      res.writeHead(502, { "Content-Type": "text/plain" });
      res.end("The app does not answer. Look at the preview in OwnAI Studio.");
    });

    res.on("close", () => inner.destroy());
    req.pipe(inner);
  });

  const upgraded = new Set();

  // WebSockets.
  server.on("upgrade", (req, socket, head) => {
    if (!isForUs(req)) return socket.destroy();

    const inner = connect(name, port);
    const headers = Object.entries(headersFor(req, port));

    inner.write(
      `${req.method} ${req.url} HTTP/1.1\r\n${headers.map(([key, value]) => `${key}: ${value}\r\n`).join("")}\r\n`,
    );
    inner.write(head);
    inner.pipe(socket).pipe(inner);

    upgraded.add(socket);
    socket.on("error", () => inner.destroy());
    socket.on("close", () => {
      upgraded.delete(socket);
      inner.destroy();
    });
    inner.on("close", () => socket.destroy());
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  return {
    url: `http://${host}:${server.address().port}/`,

    close() {
      server.close();
      server.closeAllConnections();
      upgraded.forEach((socket) => socket.destroy());
      agent.destroy();
    },
  };
}
