import type { GmEvent, GmEventType } from "./events";
import { RPC } from "./rpc";

export type RpcCall = <R = unknown>(method: string, params?: unknown) => Promise<R>;

export interface RpcNamespace {
  [method: string]: (params?: Record<string, unknown>) => Promise<unknown>;
}

export interface GmRpcClient {
  call: RpcCall;
  fs: RpcNamespace;
  proc: RpcNamespace;
  state: RpcNamespace;
  work: RpcNamespace;
  hermes: RpcNamespace;
  auth: RpcNamespace;
  sys: RpcNamespace;
}

function namespaceFrom(
  group: Record<string, string | Record<string, string>>,
  call: RpcCall
): RpcNamespace {
  const result: RpcNamespace = {};
  for (const value of Object.values(group)) {
    if (typeof value === "string") {
      result[value.split(".").pop() as string] = (params) => call(value, params ?? {});
    } else {
      for (const nested of Object.values(value)) {
        result[nested.split(".").pop() as string] = (params) => call(nested, params ?? {});
      }
    }
  }
  return result;
}

export function makeRpcClient(call: RpcCall): GmRpcClient {
  return {
    call,
    fs: namespaceFrom(RPC.fs, call),
    proc: namespaceFrom(RPC.proc, call),
    state: namespaceFrom(RPC.state, call),
    work: namespaceFrom(RPC.work, call),
    hermes: namespaceFrom(RPC.hermes, call),
    auth: namespaceFrom(RPC.auth.tcb, call),
    sys: namespaceFrom(RPC.sys, call)
  };
}

export interface GmEventBus {
  list(): Promise<GmEvent[]>;
  subscribe(handler: (event: GmEvent) => void): () => void;
}

export interface GmUiSurface {
  mount(el: unknown): void;
  toast(message: string, level?: "info" | "warn" | "error"): void;
}

export interface ModContext {
  modId: string;
  protocolVersion: string;
  project: { id: string; name?: string; requirement?: string };
  rpc: GmRpcClient;
  events: GmEventBus;
  ui: GmUiSurface;
  append(type: GmEventType, payload?: Record<string, unknown>): Promise<GmEvent>;
  log(level: "debug" | "info" | "warn" | "error", message: string, data?: unknown): void;
}

export interface ActivatableMod {
  activate?(ctx: ModContext): void | Promise<void>;
  deactivate?(): void | Promise<void>;
}
