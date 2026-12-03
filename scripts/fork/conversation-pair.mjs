#!/usr/bin/env node
// A direct text-only peer for one existing conversation. Never proxy a daemon connection.
import { execFileSync } from "node:child_process";
import { randomUUID, X509Certificate } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile } from "node:fs/promises";
import { isIPv4 } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import tls from "node:tls";

const NAME = "conversation-pair.invalid";
const MAX_FRAME = 64 * 1024;
const [command, dir] = process.argv.slice(2);
const file = (name) => join(dir, name);

async function keygen() {
  // Only a new directory: don't replace the key for an established pair.
  process.umask(0o077);
  await mkdir(dir, { mode: 0o700 });
  execFileSync("openssl", [
    "req",
    "-x509",
    "-newkey",
    "ec",
    "-pkeyopt",
    "ec_paramgen_curve:P-256",
    "-nodes",
    "-days",
    "90",
    "-subj",
    `/CN=${randomUUID()}`,
    "-addext",
    `subjectAltName=DNS:${NAME}`,
    "-addext",
    "basicConstraints=critical,CA:FALSE",
    "-addext",
    "extendedKeyUsage=clientAuth,serverAuth",
    "-keyout",
    file("private.pem"),
    "-out",
    file("public.pem"),
  ]);
  console.log(new X509Certificate(await readFile(file("public.pem"))).fingerprint256);
}

function endpoint(host, port, ephemeral = false) {
  const [first, second] = String(host).split(".").map(Number);
  if (!isIPv4(host) || !(host === "127.0.0.1" || (first === 100 && second >= 64 && second < 128)))
    throw new Error("Use loopback or a Tailscale IPv4 address");
  if (!Number.isInteger(port) || port < (ephemeral ? 0 : 1) || port > 65535)
    throw new Error("Invalid port");
  return { host, port };
}

function addresses(config, outgoing) {
  const local = [config.serverId, config.agentId],
    peer = [config.peerServerId, config.peerAgentId];
  return outgoing ? [...local, ...peer] : [...peer, ...local];
}

// One bounded JSON line. The address tuple must match the local binding; it never selects a target.
async function readFrame(stream) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > MAX_FRAME) throw new Error("Frame too large");
    chunks.push(chunk);
    if (chunk.includes(10)) {
      const data = Buffer.concat(chunks);
      if (data.indexOf(10) !== data.length - 1) throw new Error("Expected one frame");
      return JSON.parse(data.toString("utf8"));
    }
  }
  throw new Error("Peer disconnected before acknowledgement");
}

function checkPin(socket, pin) {
  if (!socket.authorized || !socket.getPeerCertificate().raw?.equals(pin.raw))
    throw new Error("Peer certificate mismatch");
}

async function serve(config, security, pin) {
  const { createHostClient } = await import("@getpaseo/client/node");
  const { readLocalCredentialForTarget } = await import("@getpaseo/server/daemon-control");
  const { port } = endpoint("127.0.0.1", config.daemonPort);
  const target = `127.0.0.1:${port}`;
  const client = createHostClient(target, {
    clientId: randomUUID(),
    reconnect: { enabled: false },
    localCredential: () =>
      readLocalCredentialForTarget(process.env.PASEO_HOME || join(homedir(), ".paseo"), target) ??
      undefined,
  });
  try {
    await client.connect();
    if (client.getLastServerInfoMessage()?.serverId !== config.serverId)
      throw new Error("Wrong local daemon");
    async function requireRecipient() {
      const agent = (await client.fetchAgent(config.agentId))?.agent;
      if (agent?.id !== config.agentId || agent.archivedAt)
        throw new Error("Recipient unavailable");
    }
    await requireRecipient();
    const server = tls.createServer(
      { ...security, requestCert: true, handshakeTimeout: 10000 },
      (socket) => {
        socket.on("error", () => socket.destroy());
        const deadline = setTimeout(() => socket.destroy(), 15000);
        socket.once("close", () => clearTimeout(deadline));
        void (async () => {
          checkPin(socket, pin);
          const body = await readFrame(socket);
          if (
            !body ||
            Object.keys(body).length !== 2 ||
            JSON.stringify(body.pair) !== JSON.stringify(addresses(config, false)) ||
            typeof body.text !== "string" ||
            !body.text.trim()
          )
            throw new Error("Expected only text");
          await requireRecipient();
          // A failed acknowledgement after submission is not evidence that the message was refused.
          try {
            const result = await client.sendAgentMessage(config.agentId, body.text, {
              sourceAgentId: config.peerAgentId,
              sourceAgentServerId: config.peerServerId,
              activeTurnBehavior: "steer",
            });
            socket.end(result.deliveryStatus === "queued" ? '"queued"\n' : '"unknown"\n');
          } catch {
            socket.end('"unknown"\n');
          }
        })().catch(() => socket.end('"refused"\n'));
      },
    );
    server.listen(endpoint(config.listenAddress, config.listenPort, true));
    await once(server, "listening");
    console.log(`Listening on ${server.address().address}:${server.address().port}`);
    await once(server, "close");
  } finally {
    await client.close();
  }
}

async function send(config, security, pin) {
  if (process.env.PASEO_AGENT_ID !== config.agentId)
    throw new Error("Not the paired local conversation");
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > MAX_FRAME) throw new Error("Message too large");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  const frame = JSON.stringify({ pair: addresses(config, true), text }) + "\n";
  if (!text.trim() || Buffer.byteLength(frame) > MAX_FRAME)
    throw new Error("Message empty or too large");
  const socket = tls.connect({
    ...security,
    ...endpoint(config.peerAddress, config.peerPort),
    servername: NAME,
  });
  const timeout = setTimeout(
    () => socket.destroy(new Error("Peer timed out; delivery unknown")),
    15000,
  );
  try {
    await once(socket, "secureConnect");
    checkPin(socket, pin);
    socket.write(frame);
    const result = await readFrame(socket);
    if (result === "refused") throw new Error("Peer refused message");
    if (result !== "queued") throw new Error("Delivery unknown; check with peer before resending");
    console.log("Queued in peer conversation");
  } finally {
    clearTimeout(timeout);
    socket.destroy();
  }
}

try {
  if (!dir || process.argv.length !== 4 || !["keygen", "serve", "send"].includes(command))
    throw new Error("Usage: conversation-pair.mjs keygen|serve|send PAIR_DIRECTORY");
  if (command === "keygen") await keygen();
  else {
    const config = JSON.parse(await readFile(file("pair.json"), "utf8"));
    for (const field of ["serverId", "agentId", "peerServerId", "peerAgentId"]) {
      if (typeof config[field] !== "string" || !config[field].trim())
        throw new Error(`Missing ${field}`);
    }
    const [cert, key, ca] = await Promise.all(
      ["public.pem", "private.pem", "peer.pem"].map((name) => readFile(file(name))),
    );
    const pin = new X509Certificate(ca);
    if (pin.raw.equals(new X509Certificate(cert).raw))
      throw new Error("Use separate keys on the two workstations");
    const security = { cert, key, ca, rejectUnauthorized: true, minVersion: "TLSv1.3" };
    await (command === "serve" ? serve : send)(config, security, pin);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
