import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { classify as mockClassify } from "./mock-ai.mjs";
import { INVALID_INPUT, MODEL_TIMEOUT_MS, parseInput, triage } from "./triage.mjs";

const MAX_BODY_BYTES = 64 * 1024;

const html = await readFile(new URL("./index.html", import.meta.url));
const ui = await readFile(new URL("./ui.mjs", import.meta.url));

function json(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function defaultLog(reason, detail) {
  console.warn(`[triage] manual_review: ${reason}`, detail instanceof Error ? detail.message : detail);
}

export function createApp({ classify = mockClassify, timeoutMs = MODEL_TIMEOUT_MS, log = defaultLog } = {}) {
  return createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(html);
      return;
    }
    if (request.method === "GET" && request.url === "/ui.mjs") {
      response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
      response.end(ui);
      return;
    }
    if (request.method !== "POST" || request.url !== "/api/triage") {
      return json(response, 404, { status: "not_found" });
    }
    try {
      const rawBody = await readBody(request);
      const text = rawBody === null ? null : parseInput(rawBody);
      if (text === null) return json(response, 400, INVALID_INPUT);
      return json(response, 200, await triage(text, { classify, timeoutMs, log }));
    } catch (error) {
      console.error("[triage] unexpected error", error);
      if (!response.headersSent) json(response, 500, { status: "server_error" });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, "127.0.0.1", () => {
    console.log(`Listening on http://127.0.0.1:${port}`);
  });
}
