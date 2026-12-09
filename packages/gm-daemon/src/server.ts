import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";
import {
  addSseClient,
  assertProjectId,
  createProject,
  flowRoute,
  getEvents,
  health,
  listMods,
  listProjects,
  removeSseClient,
  runProject,
  shipProject,
  undoProject
} from "./core";
import { arch, DEV_ORIGIN, uiDist } from "./config";
import { handleRpc } from "./rpc";
import { handleMcp } from "./mcp";
import { ensureToken, readTokenHeader, tokenMatches } from "./token";
import { GM_PROTOCOL_VERSION } from "gm-protocol";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(text);
}

function sendRpcError(res: http.ServerResponse, status: number, code: string, message: string): void {
  sendJson(res, status, { v: 1, id: "", ok: false, error: { code, message } });
}

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}

function originAllowed(_req: http.IncomingMessage, origin: string): boolean {
  if (origin === DEV_ORIGIN) {
    return true;
  }
  // Only trust loopback hostnames. We deliberately do NOT compare Origin to
  // the Host header: under DNS rebinding both are the attacker's domain while
  // the socket still lands on 127.0.0.1 (audit #4).
  try {
    const url = new URL(origin);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return false;
    }
    return isLoopbackHost(url.hostname);
  } catch {
    return false;
  }
}

function applyCors(req: http.IncomingMessage, res: http.ServerResponse): void {
  const origin = req.headers.origin;
  if (origin && originAllowed(req, origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,X-GM-Token");
  }
}

function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new Error("请求体过大"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8").trim();
        resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {});
      } catch {
        reject(new Error("JSON 解析失败"));
      }
    });
    req.on("error", reject);
  });
}

function isWithin(base: string, file: string): boolean {
  const rel = path.relative(base, file);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel));
}

/**
 * N3a: the UI token is injected into the same-origin HTML document instead of
 * being minted by an HTTP endpoint. A separate `/api/session` that returned the
 * full-capability token let any local process (including an MCP client) elevate
 * itself by one POST. Only the page that the daemon itself renders receives the
 * token; local developers can use `--print-token` or read the token file.
 */
function injectSessionBootstrap(html: string): string {
  const bootstrap =
    `<script>window.__GM_TOKEN__=${JSON.stringify(ensureToken())};` +
    `window.__GM_PROTOCOL_VERSION__=${JSON.stringify(GM_PROTOCOL_VERSION)};` +
    `window.__GM_DEV_ORIGIN__=${JSON.stringify(DEV_ORIGIN)};</script>`;
  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `${bootstrap}</head>`);
  }
  return `${bootstrap}${html}`;
}

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): void {
  const dist = path.resolve(uiDist());
  let relativePath: string;
  try {
    relativePath = pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^\/+/, "");
  } catch {
    res.writeHead(400);
    res.end("bad request");
    return;
  }
  let file = path.resolve(dist, relativePath);
  if (!isWithin(dist, file)) {
    res.writeHead(403);
    res.end("forbidden");
    return;
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    file = path.join(dist, "index.html");
  }
  if (!fs.existsSync(file)) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(
      "<!doctype html><meta charset=utf-8><h1>GameMagic UI 尚未构建</h1><p>请运行 <code>yarn build:ui</code> 后刷新。</p>"
    );
    return;
  }
  const type = CONTENT_TYPES[path.extname(file)] || "application/octet-stream";
  if (path.basename(file).toLowerCase() === "index.html") {
    const html = injectSessionBootstrap(fs.readFileSync(file, "utf8"));
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
    res.end(html);
    return;
  }
  res.writeHead(200, { "Content-Type": type });
  fs.createReadStream(file).pipe(res);
}

function serveModuleFile(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string
): void {
  const match = /^\/mods\/([^/]+)\/(.+)$/.exec(pathname);
  if (!match) {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  const modId = decodeURIComponent(match[1]);
  const mod = listMods().find((item) => item.id === modId);
  if (!mod) {
    res.writeHead(404);
    res.end("module not found");
    return;
  }
  let relative: string;
  try {
    relative = decodeURIComponent(match[2]);
  } catch {
    res.writeHead(400);
    res.end("bad request");
    return;
  }
  const base = path.resolve(mod.dir);
  const file = path.resolve(base, relative);
  if (!isWithin(base, file) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  const type = CONTENT_TYPES[path.extname(file)] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": type });
  fs.createReadStream(file).pipe(res);
}

function streamSse(req: http.IncomingMessage, res: http.ServerResponse): void {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache",
    Connection: "keep-alive"
  });
  res.write(": connected\n\n");
  const client = { write: (chunk: string) => res.write(chunk) };
  addSseClient(client);
  const timer = setInterval(() => res.write(": ping\n\n"), 15000);
  req.on("close", () => {
    clearInterval(timer);
    removeSseClient(client);
  });
}

async function handleLegacyRest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string
): Promise<void> {
  if (pathname === "/api/projects" && req.method === "GET") {
    sendJson(res, 200, listProjects());
    return;
  }

  if (pathname === "/api/projects" && req.method === "POST") {
    const body = await readBody(req);
    const created = await createProject({
      name: String(body.name ?? ""),
      requirement: String(body.requirement ?? "")
    });
    sendJson(res, 201, created);
    return;
  }

  const match = /^\/api\/projects\/([^/]+)(?:\/([^/]+))?$/.exec(pathname);
  if (match) {
    let projectId: string;
    try {
      projectId = decodeURIComponent(match[1]);
    } catch {
      sendJson(res, 400, { error: "项目 id 不合法" });
      return;
    }
    try {
      assertProjectId(projectId);
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
      return;
    }
    const action = match[2];
    const shipRoute = flowRoute("ship");
    if (!action && req.method === "GET") {
      sendJson(res, 200, getEvents(projectId));
      return;
    }
    if (action === "events" && req.method === "GET") {
      sendJson(res, 200, getEvents(projectId));
      return;
    }
    if (action === "run" && req.method === "POST") {
      sendJson(res, 200, await runProject(projectId));
      return;
    }
    if (shipRoute && action === shipRoute && req.method === "POST") {
      sendJson(res, 200, await shipProject(projectId));
      return;
    }
    if (action === "undo" && req.method === "POST") {
      sendJson(res, 200, undoProject(projectId));
      return;
    }
    sendJson(res, 404, { error: "未知接口" });
    return;
  }

  sendJson(res, 404, { error: "未知接口" });
}

async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  applyCors(req, res);

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || "/", "http://127.0.0.1");
  const pathname = url.pathname;

  if (pathname === "/api/rpc" && req.method === "POST") {
    const origin = req.headers.origin;
    if (origin && !originAllowed(req, origin)) {
      sendRpcError(res, 403, "E_FORBIDDEN", "Origin 不被允许");
      return;
    }
    await handleRpc(req, res);
    return;
  }

  if (pathname === "/mcp") {
    const mcpOrigin = req.headers.origin;
    if (mcpOrigin && !originAllowed(req, mcpOrigin)) {
      sendJson(res, 403, { error: "Origin 不被允许" });
      return;
    }
    await handleMcp(req, res);
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    const origin = req.headers.origin;
    if (origin && !originAllowed(req, origin)) {
      sendJson(res, 403, { error: "Origin 不被允许" });
      return;
    }
  }

  if (pathname === "/api/health" && req.method === "GET") {
    sendJson(res, 200, await health());
    return;
  }

  if (pathname === "/api/stream" && req.method === "GET") {
    // SSE carries prompts, file paths and model output; it must not be
    // readable by an arbitrary local process (audit #16). EventSource cannot
    // set headers, so the token may also arrive as ?token=.
    const expected = ensureToken();
    const provided = readTokenHeader(req) || url.searchParams.get("token") || "";
    if (!tokenMatches(provided, expected)) {
      sendJson(res, 401, { error: "缺少或错误的 X-GM-Token" });
      return;
    }
    streamSse(req, res);
    return;
  }

  if (pathname === "/api/mods" && req.method === "GET") {
    sendJson(
      res,
      200,
      listMods().map((mod) => ({ ...mod.manifest, entryUrl: mod.entryUrl }))
    );
    return;
  }

  if (pathname === "/api/session") {
    // N3a: this endpoint used to mint the UI token for anyone who could POST to
    // loopback. It is gone. The token now ships inside the same-origin
    // index.html (injectSessionBootstrap); keep an explicit 404 so the SPA
    // fallback never serves that HTML to a token-hunting request either.
    sendJson(res, 404, { error: "会话令牌不再通过 HTTP 交换" });
    return;
  }

  if (pathname.startsWith("/mods/") && req.method === "GET") {
    serveModuleFile(req, res, pathname);
    return;
  }

  if (arch() === "v01" && pathname.startsWith("/api/")) {
    await handleLegacyRest(req, res, pathname);
    return;
  }

  if (req.method === "GET") {
    serveStatic(req, res, pathname);
    return;
  }

  sendJson(res, 404, { error: "未知接口" });
}

export function createApp(): http.Server {
  return http.createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      const status = /已存在/.test(message) ? 409 : 400;
      if (!res.headersSent) {
        sendJson(res, status, { error: message });
      } else {
        res.end();
      }
    });
  });
}
