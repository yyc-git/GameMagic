import type { GmEvent, HealthResponse, ProjectSummary, TaskState } from "gm-protocol";
import { RPC } from "gm-protocol";

let token = "";
let protocolVersion = "0.2.0";
let idCounter = 0;

export class RpcError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "RpcError";
    this.code = code;
  }
}

export interface SessionInfo {
  token: string;
  protocolVersion: string;
}

export async function loadSession(): Promise<SessionInfo> {
  // Session token is exchanged over POST (never a bare GET) so a rebinding
  // attacker page cannot read it (audit #4).
  const res = await fetch("/api/session", { method: "POST" });
  if (!res.ok) {
    throw new Error(`无法获取会话令牌: ${res.status}`);
  }
  const body = (await res.json()) as SessionInfo;
  token = body.token;
  protocolVersion = body.protocolVersion || protocolVersion;
  return body;
}

export function getProtocolVersion(): string {
  return protocolVersion;
}

export async function rpc<R = unknown>(method: string, params: Record<string, unknown> = {}): Promise<R> {
  const body = JSON.stringify({
    v: 1,
    id: `ui-${Date.now()}-${(idCounter += 1)}`,
    modId: "gm-ui",
    method,
    params
  });
  let res = await fetch("/api/rpc", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-GM-Token": token },
    body
  });
  if (res.status === 401) {
    await loadSession();
    res = await fetch("/api/rpc", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-GM-Token": token },
      body
    });
  }
  const payload = (await res.json()) as {
    ok: boolean;
    result?: R;
    error?: { code: string; message: string };
  };
  if (!payload.ok) {
    throw new RpcError(payload.error?.code ?? "E_INTERNAL", payload.error?.message ?? "RPC 失败");
  }
  return payload.result as R;
}

export function health(): Promise<HealthResponse> {
  return rpc<HealthResponse>(RPC.sys.health, {});
}

interface FsListResult {
  entries: { name: string; kind: "file" | "dir"; size: number }[];
}

export async function listProjects(): Promise<ProjectSummary[]> {
  let listing: FsListResult;
  try {
    listing = await rpc<FsListResult>(RPC.fs.list, { ref: { root: "projects", path: "." } });
  } catch {
    return [];
  }
  const out: ProjectSummary[] = [];
  for (const entry of listing.entries) {
    if (entry.kind !== "dir" || entry.name.startsWith(".")) {
      continue;
    }
    try {
      const file = await rpc<{ content: string }>(RPC.fs.read, {
        ref: { root: "project", projectId: entry.name, path: ".gamemagic/config.json" }
      });
      const config = JSON.parse(file.content) as {
        name?: string;
        requirement?: string;
        createdAt?: string;
        revoked?: boolean;
      };
      if (config.revoked === true) {
        continue;
      }
      out.push({
        id: entry.name,
        name: config.name ?? entry.name,
        createdAt: config.createdAt ?? new Date(0).toISOString(),
        requirement: config.requirement
      });
    } catch {
      // not a GameMagic project
    }
  }
  out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return out;
}

export function getTask(projectId: string): Promise<TaskState | null> {
  return rpc<TaskState | null>(RPC.state.taskGet, { projectId });
}

export function listEvents(projectId: string): Promise<GmEvent[]> {
  return rpc<GmEvent[]>(RPC.state.eventsList, { projectId });
}

export function subscribeEvents(handler: (event: GmEvent) => void): () => void {
  // EventSource cannot set headers; pass the token as a query param so the SSE
  // endpoint can authenticate too (audit #16).
  const source = new EventSource(`/api/stream?token=${encodeURIComponent(token)}`);
  source.onmessage = (message) => {
    try {
      const data = JSON.parse(message.data) as { event?: GmEvent };
      if (data.event) {
        handler(data.event);
      }
    } catch {
      // ignore malformed frame
    }
  };
  return () => source.close();
}

export function slugify(value: string): string {
  const id = String(value || "")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-");
  return id || `project-${Date.now()}`;
}
