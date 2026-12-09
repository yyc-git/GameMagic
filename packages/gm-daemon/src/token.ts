import { randomBytes, timingSafeEqual } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { IncomingMessage } from "node:http";
import { mcpTokenFile, tokenFile } from "./config";

export type TokenPrincipal = "ui" | "mcp";

function readOrCreate(file: string): string {
  try {
    const existing = fs.readFileSync(file, "utf8").trim();
    if (existing) {
      return existing;
    }
  } catch {
    // not created yet
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const token = randomBytes(24).toString("hex");
  fs.writeFileSync(file, token, { encoding: "utf8", mode: 0o600 });
  return token;
}

/** UI token: full capability set for `/api/rpc`, `/api/stream`, `/api/session`. */
export function ensureToken(): string {
  return readOrCreate(tokenFile());
}

/** Agent/MCP token: restricted capability set (work-root writes only). */
export function ensureMcpToken(): string {
  return readOrCreate(mcpTokenFile());
}

export function readTokenHeader(req: IncomingMessage): string {
  const value = req.headers["x-gm-token"];
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }
  return typeof value === "string" ? value : "";
}

export function tokenMatches(provided: string, expected: string): boolean {
  if (!provided || !expected) {
    return false;
  }
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export function tokenValid(req: IncomingMessage, expected: string): boolean {
  return tokenMatches(readTokenHeader(req), expected);
}

/** Map a presented token to its principal, or null when it is not valid. */
export function identifyToken(provided: string): TokenPrincipal | null {
  if (!provided) {
    return null;
  }
  if (tokenMatches(provided, ensureToken())) {
    return "ui";
  }
  if (tokenMatches(provided, ensureMcpToken())) {
    return "mcp";
  }
  return null;
}
