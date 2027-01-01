import assert from "node:assert/strict";
import { test } from "node:test";

import { isFromThisComputer } from "../lib/auth/request.js";
import { fromHere, gatewayOf, isDockerHost } from "../lib/docker.js";
import { fetchModels } from "../lib/llama/server.js";

const ROUTES = `Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask
eth0\t00000000\t010012AC\t0003\t0\t0\t0\t00000000
eth0\t000012AC\t00000000\t0001\t0\t0\t0\t0000FFFF
`;

test("the gateway is read from the routes", () => {
  assert.equal(gatewayOf(ROUTES), "172.18.0.1");
  assert.equal(gatewayOf("Iface\tDestination\tGateway\n"), null);
  assert.equal(gatewayOf(""), null);
});

test("the gateway is this computer only when nobody else can reach it", () => {
  const isHost = (address, publishedOn) =>
    isDockerHost(address, { publishedOn, gatewayAddress: "172.18.0.1" });

  assert.equal(isHost("172.18.0.1", "127.0.0.1"), true);
  assert.equal(isHost("::ffff:172.18.0.1", "127.0.0.1"), true);

  // Another container, or a computer on the network.
  assert.equal(isHost("172.18.0.3", "127.0.0.1"), false);
  assert.equal(isHost("192.168.1.20", "127.0.0.1"), false);

  // Published for the network, or not in Docker at all.
  assert.equal(isHost("172.18.0.1", "0.0.0.0"), false);
  assert.equal(isHost("172.18.0.1", "192.168.1.5"), false);
  assert.equal(isHost("172.18.0.1", ""), false);
  assert.equal(isHost("172.18.0.1", undefined), false);
});

test("a request through Docker counts as this computer, a proxied one not", () => {
  const from = (headers, publishedOn = "127.0.0.1") =>
    isFromThisComputer(
      { socket: { remoteAddress: "172.18.0.1" }, headers },
      { publishedOn, gatewayAddress: "172.18.0.1" }
    );

  assert.equal(from({}), true);
  assert.equal(from({ "x-forwarded-for": "::ffff:172.18.0.1" }), true);
  assert.equal(from({ "x-forwarded-for": "192.168.1.20" }), false);
  assert.equal(from({ "x-forwarded-for": "192.168.1.20, 172.18.0.1" }), false);
  assert.equal(from({ forwarded: "for=192.168.1.20" }), false);
  assert.equal(from({}, "0.0.0.0"), false);
});

test("localhost is the computer outside the container", () => {
  const host = "host.docker.internal";

  assert.equal(fromHere("http://127.0.0.1:8081", host), `http://${host}:8081`);
  assert.equal(fromHere("http://localhost", host), `http://${host}`);
  assert.equal(fromHere("http://[::1]:8080/v1", host), `http://${host}:8080/v1`);

  assert.equal(fromHere("http://192.168.1.5:8080", host), "http://192.168.1.5:8080");
  assert.equal(fromHere("http://localhost.example:80", host), "http://localhost.example:80");
  assert.equal(fromHere("http://127.0.0.1:8081", ""), "http://127.0.0.1:8081");
  assert.equal(fromHere(undefined, host), undefined);
});

test("a model server that Docker can't reach gets a hint, others don't", async () => {
  // Nothing listens on port 1.
  const url = "http://127.0.0.1:1";
  const messageOf = (connectTo) =>
    fetchModels(url, connectTo).then(
      () => assert.fail("nothing should answer"),
      (error) => error.message
    );

  assert.doesNotMatch(await messageOf(), /Docker/);

  const inDocker = await messageOf((address) => fromHere(address, "localhost"));

  assert.match(inDocker, /^No model server answered at http:\/\/127\.0\.0\.1:1\./);
  assert.match(inDocker, /On Linux without Docker Desktop/);
});
