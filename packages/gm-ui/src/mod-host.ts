import type {
  GmRpcClient,
  ModContext,
  ModuleManifest,
  PlatformModuleKind,
  PlatformModulesView
} from "gm-protocol";
import { makeRpcClient, validateManifest } from "gm-protocol";

function methodAllowed(permissions: string[], method: string): boolean {
  const parts = method.split(".");
  for (let i = 1; i <= parts.length; i += 1) {
    if (permissions.includes(`${parts.slice(0, i).join(".")}.*`)) {
      return true;
    }
  }
  return permissions.includes(method);
}

/**
 * Enforce the manifest's declared permissions at runtime. Previously
 * `permissions` was only a lint-time declaration, so a module could call any
 * namespace it liked (audit #14).
 */
function permissionedRpc(rpc: GmRpcClient, permissions: string[]): GmRpcClient {
  const call = <R = unknown>(method: string, params?: unknown): Promise<R> => {
    if (!methodAllowed(permissions, method)) {
      const error = new Error(`权限不足: ${method} 不在 [${permissions.join(", ")}]`) as Error & {
        code?: string;
      };
      error.code = "E_FORBIDDEN";
      return Promise.reject(error);
    }
    return rpc.call<R>(method, params);
  };
  return makeRpcClient(call);
}

export function withPermissions(ctx: ModContext, permissions: string[]): ModContext {
  return { ...ctx, rpc: permissionedRpc(ctx.rpc, permissions) };
}

function looksLikeContext(value: unknown): value is ModContext {
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as Partial<ModContext>;
  return Boolean(candidate.rpc && candidate.project);
}

export interface RawManifest extends ModuleManifest {
  entryUrl?: string;
}

export type ModLoadStatus = "loaded" | "incompatible" | "error";

export interface ModStatus {
  id: string;
  manifest: RawManifest;
  status: ModLoadStatus;
  label: string;
  reasons: string[];
  detail?: string;
}

interface LoadedMod {
  manifest: RawManifest;
  exports: Record<string, any>;
}

export interface LoadDeps {
  fetchManifests(): Promise<RawManifest[]>;
  importModule(url: string): Promise<Record<string, any>>;
}

export interface HostGlobals {
  loaded: string[];
  activated: string[];
  statuses: ModStatus[];
}

function labelOf(manifest: RawManifest): string {
  const params = (manifest.params ?? {}) as Record<string, unknown>;
  return typeof params.label === "string" ? params.label : manifest.id;
}

export class ModHost {
  readonly statuses: ModStatus[] = [];
  readonly loaded = new Map<string, LoadedMod>();
  readonly activated = new Set<string>();
  private readonly subscriptions = new Map<string, Set<() => void>>();

  constructor(private readonly hostProtocol: string) {}

  async load(deps: LoadDeps): Promise<ModStatus[]> {
    this.statuses.length = 0;
    this.loaded.clear();
    let manifests: RawManifest[] = [];
    try {
      manifests = await deps.fetchManifests();
    } catch (err) {
      this.statuses.push({
        id: "(manifests)",
        manifest: {} as RawManifest,
        status: "error",
        label: "模组清单",
        reasons: [err instanceof Error ? err.message : String(err)]
      });
      return this.statuses;
    }
    for (const manifest of manifests) {
      const validation = validateManifest(manifest, this.hostProtocol);
      if (!validation.ok) {
        this.statuses.push({
          id: manifest.id,
          manifest,
          status: validation.incompatible ? "incompatible" : "error",
          label: labelOf(manifest),
          reasons: validation.reasons,
          detail: validation.reasons.join("；")
        });
        continue;
      }
      const entry = manifest.entryUrl ?? manifest.entry;
      try {
        const exports = await deps.importModule(entry);
        this.loaded.set(manifest.id, { manifest, exports });
        this.statuses.push({
          id: manifest.id,
          manifest,
          status: "loaded",
          label: labelOf(manifest),
          reasons: []
        });
      } catch (err) {
        this.statuses.push({
          id: manifest.id,
          manifest,
          status: "error",
          label: labelOf(manifest),
          reasons: [err instanceof Error ? err.message : String(err)],
          detail: `缺少产物或加载失败: ${entry}`
        });
      }
    }
    return this.statuses;
  }

  async activate(id: string, ctx: ModContext): Promise<boolean> {
    const mod = this.loaded.get(id);
    if (!mod) {
      return false;
    }
    if (!this.subscriptions.has(id)) {
      this.subscriptions.set(id, new Set());
    }
    const tracked: ModContext = withPermissions(
      {
        ...ctx,
        events: {
          list: () => ctx.events.list(),
          subscribe: (handler) => {
            const unsubscribe = ctx.events.subscribe(handler);
            this.subscriptions.get(id)?.add(unsubscribe);
            return () => {
              this.subscriptions.get(id)?.delete(unsubscribe);
              unsubscribe();
            };
          }
        }
      },
      mod.manifest.permissions ?? []
    );
    if (typeof mod.exports.activate === "function") {
      await mod.exports.activate(tracked);
    }
    this.activated.add(id);
    return true;
  }

  async deactivate(id: string): Promise<void> {
    const mod = this.loaded.get(id);
    if (mod && typeof mod.exports.deactivate === "function") {
      await mod.exports.deactivate();
    }
    const subs = this.subscriptions.get(id);
    if (subs) {
      for (const unsubscribe of subs) {
        unsubscribe();
      }
      subs.clear();
    }
    this.activated.delete(id);
  }

  async invoke<T = unknown>(id: string, name: string, ...args: unknown[]): Promise<T> {
    const mod = this.loaded.get(id);
    if (!mod) {
      throw new Error(`模组未加载: ${id}`);
    }
    const fn = mod.exports[name];
    if (typeof fn !== "function") {
      throw new Error(`模组 ${id} 未导出 ${name}()`);
    }
    const guarded = args.map((arg) =>
      looksLikeContext(arg) ? withPermissions(arg, mod.manifest.permissions ?? []) : arg
    );
    return (await fn(...guarded)) as T;
  }

  globals(): HostGlobals {
    return {
      loaded: [...this.loaded.keys()],
      activated: [...this.activated],
      statuses: this.statuses
    };
  }
}

export function installHostGlobals(host: ModHost, target: Record<string, unknown>): void {
  target.__GM_MOD_HOST__ = host.globals();
}

/**
 * Resolve the default module for a kind from `sys.platformModules`. The UI
 * never names a concrete module id; the daemon decides by kind and priority.
 */
export async function defaultModuleId(
  kind: PlatformModuleKind,
  loadView: () => Promise<PlatformModulesView>
): Promise<string> {
  const view = await loadView();
  const candidates = view.kinds[kind] ?? [];
  const chosen = candidates.find((item) => item.status === "available");
  if (!chosen) {
    throw new Error(`E_MODULE_KIND_UNAVAILABLE: ${kind}`);
  }
  return chosen.id;
}
