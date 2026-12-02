import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createServer as unixServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";
import { navigationMiddleware } from "./interloquarium";

const http = createServer((req, res) => navigationMiddleware(req, res, () => res.end()));
const lines: string[] = [];
const ipc = unixServer((socket) => {
  let line = "";
  socket.on("data", (chunk) => {
    line += chunk.toString();
    if (!line.endsWith("\n")) return;
    lines.push(line);
    socket.write("o");
    socket.end("k\n");
  });
});
const position = {
  version: 1,
  deckId: "oxifoc",
  sessionId: "d6746ddc-fb43-4a98-9659-e9e14586be31",
  seq: 7,
  slideId: null,
  slideNo: 2,
  step: 0,
  stepsTotal: 0,
};
let dir: string;
let origin: string;
function post(body: string, source = origin) {
  return fetch(origin + "/__interloquarium/slide", {
    method: "POST",
    headers: { Origin: source, "Content-Type": "application/json" },
    body,
  });
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ipc-"));
  vi.stubEnv("XDG_RUNTIME_DIR", dir);
  await mkdir(join(dir, "interloquarium"));
  ipc.listen(join(dir, "interloquarium", "control.sock"));
  await once(ipc, "listening");
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  origin = "http://127.0.0.1:" + (http.address() as AddressInfo).port;
});
afterAll(async () => {
  http.closeAllConnections();
  await Promise.all(
    [http, ipc].map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  );
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

it("sends one compact position line and accepts a split acknowledgement", async () => {
  const response = await post(JSON.stringify(position, null, 2));
  expect(response.status).toBe(204);
  expect(lines).toContain("presentation-slide " + JSON.stringify(position) + "\n");
});
it("rejects other origins, extra data and oversized messages before opening the socket", async () => {
  const count = lines.length;
  expect((await post(JSON.stringify(position), "http://other.invalid")).status).toBe(403);
  expect((await post(JSON.stringify({ ...position, script: "unrelated" }))).status).toBe(400);
  expect((await post(" ".repeat(1025))).status).toBe(413);
  expect(lines).toHaveLength(count);
});
it("reports an unavailable resident without starting one", async () => {
  vi.stubEnv("XDG_RUNTIME_DIR", join(dir, "missing"));
  try {
    expect((await post(JSON.stringify(position))).status).toBe(503);
  } finally {
    vi.stubEnv("XDG_RUNTIME_DIR", dir);
  }
});
