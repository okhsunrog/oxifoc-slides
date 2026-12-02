import type { IncomingMessage } from "node:http";
import { createConnection } from "node:net";
import { isAbsolute, join } from "node:path";
import type { Connect, Plugin } from "vite-plus";

const fields = [
  "version",
  "deckId",
  "sessionId",
  "seq",
  "slideId",
  "slideNo",
  "step",
  "stepsTotal",
];
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const counter = (n: unknown, min: number, max = Number.MAX_SAFE_INTEGER): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;

function compactPosition(body: string) {
  const p = JSON.parse(body);
  if (
    !p ||
    Object.keys(p).length !== fields.length ||
    !fields.every((k) => Object.hasOwn(p, k)) ||
    p.version !== 1 ||
    p.deckId !== "oxifoc" ||
    typeof p.sessionId !== "string" ||
    !uuid.test(p.sessionId) ||
    !counter(p.seq, 1) ||
    !counter(p.slideNo, 1, 0xffffffff) ||
    !counter(p.stepsTotal, 0, 0xffffffff) ||
    !counter(p.step, 0, p.stepsTotal) ||
    !(
      p.slideId === null ||
      (typeof p.slideId === "string" && /^[A-Za-z0-9_-]{1,96}$/.test(p.slideId))
    )
  )
    return;
  return JSON.stringify(p);
}

function isLocalOrigin(req: IncomingMessage) {
  const peer = req.socket.remoteAddress?.replace(/^::ffff:/, "");
  if (!(peer === "::1" || peer?.startsWith("127."))) return false;
  const host = req.headers.host;
  if (!host || !/^(localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d+)?$/i.test(host)) return false;
  const scheme = "encrypted" in req.socket && req.socket.encrypted ? "https" : "http";
  return req.headers.origin === scheme + "://" + host;
}

async function acknowledge(json: string) {
  const root = process.env.XDG_RUNTIME_DIR;
  if (!root || !isAbsolute(root)) return false;
  return new Promise<boolean>((resolve) => {
    const socket = createConnection(join(root, "interloquarium", "control.sock"));
    const finish = (ok: boolean) => {
      clearTimeout(deadline);
      socket.destroy();
      resolve(ok);
    };
    const deadline = setTimeout(() => finish(false), 1000);
    socket.on("connect", () => socket.write("presentation-slide " + json + "\n"));
    let reply = "";
    socket.on("data", (chunk) => {
      reply += chunk.toString("utf8");
      if (reply === "ok\n" || !"ok\n".startsWith(reply)) finish(reply === "ok\n");
    });
    socket.on("error", () => finish(false));
    socket.on("close", () => finish(false));
  });
}

export const navigationMiddleware: Connect.NextHandleFunction = async (req, res, next) => {
  if (req.url !== "/__interloquarium/slide") return next();
  const end = (status: number) => {
    res.statusCode = status;
    res.end();
  };
  if (req.method !== "POST") return end(405);
  if (!isLocalOrigin(req)) return end(403);
  if (req.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() !== "application/json")
    return end(415);
  const limit = 1024;
  if (Number(req.headers["content-length"]) > limit) return end(413);
  let json: string | undefined;
  try {
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      bytes += chunk.length;
      if (bytes > limit) {
        req.resume();
        return end(413);
      }
      chunks.push(chunk);
    }
    json = compactPosition(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return end(400);
  }
  if (!json) return end(400);
  try {
    end((await acknowledge(json)) ? 204 : 503);
  } catch {
    end(503);
  }
};

export function interloquarium(): Plugin {
  return {
    name: "interloquarium-dev-navigation",
    configureServer(server) {
      server.middlewares.use(navigationMiddleware);
    },
  };
}
