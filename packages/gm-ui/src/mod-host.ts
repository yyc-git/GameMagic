import type { ModContext, ModuleManifest } from "gm-protocol";
import { validateManifest } from "gm-protocol";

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
    const tracked: ModContext = {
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
    };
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
    return (await fn(...args)) as T;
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
