/**
 * Local development server (synthetic mode). Converts Node HTTP requests into
 * API Gateway v2 events and invokes the same app used by the Lambda handler.
 */
import { createServer } from "node:http";
import { createApp } from "../app";
import { loadSettings } from "../utils/config";
import { apiEvent } from "./event";

const settings = loadSettings();
if (settings.dataMode !== "synthetic") throw new Error("The local server only runs in DATA_MODE=synthetic");
const app = createApp({ settings });
const port = Number(process.env.PORT ?? 8787);

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers[k] = v;
  const ct = headers["content-type"] ?? "";
  const textual = ct.includes("json") || ct.startsWith("text/");
  const result = await app.handle(
    apiEvent(req.method ?? "GET", req.url ?? "/", { headers: { ...headers, "x-forwarded-proto": "http" }, host: req.headers.host, body: body && (textual ? body.toString("utf8") : body) }),
  );
  res.writeHead(result.statusCode ?? 200, result.headers as Record<string, string>);
  res.end(result.body ?? "");
}).listen(port, "127.0.0.1", () => console.log(`CareShield API (synthetic) on http://127.0.0.1:${port}`));
