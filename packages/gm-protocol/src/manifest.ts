export interface ModuleManifest {
  id: string;
  kind: string;
  layer: string;
  version: string;
  protocol: string;
  protocolRange: string;
  format: "esm";
  entry: string;
  exports: string[];
  permissions: string[];
  params?: Record<string, unknown>;
  ui?: { action?: boolean; panel?: string | null };
}

function parse(version: string): [number, number, number] {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(String(version).trim());
  if (!match) {
    return [0, 0, 0];
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compare(a: [number, number, number], b: [number, number, number]): number {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) {
      return a[i] < b[i] ? -1 : 1;
    }
  }
  return 0;
}

/**
 * Minimal semver range check used by the module host. Supports `*`, exact,
 * `^x.y.z`, `~x.y.z`, `>=x.y.z`, `<=x.y.z`, `>x.y.z`, `<x.y.z`.
 */
export function satisfiesRange(version: string, range: string): boolean {
  const v = parse(version);
  const text = String(range || "*").trim();
  if (!text || text === "*") {
    return true;
  }
  const clause = (part: string): boolean => {
    const raw = part.trim();
    if (!raw) {
      return true;
    }
    const match = /^(\^|~|>=|<=|>|<|=)?\s*(\d+\.\d+\.\d+)$/.exec(raw);
    if (!match) {
      return false;
    }
    const op = match[1] ?? "=";
    const target = parse(match[2]);
    const cmp = compare(v, target);
    if (op === "=") {
      return cmp === 0;
    }
    if (op === "^") {
      // semver caret: for 0.x the minor is the "breaking" component, so
      // ^0.2.3 must stay within 0.2.x (not allow 0.9.0).
      if (target[0] === 0) {
        return cmp >= 0 && v[0] === 0 && v[1] === target[1];
      }
      return cmp >= 0 && v[0] === target[0];
    }
    if (op === "~") {
      return cmp >= 0 && v[0] === target[0] && v[1] === target[1];
    }
    if (op === ">=") {
      return cmp >= 0;
    }
    if (op === "<=") {
      return cmp <= 0;
    }
    if (op === ">") {
      return cmp > 0;
    }
    return cmp < 0;
  };
  return text.split("||").some((alternate) =>
    alternate
      .split(/\s+/)
      .filter(Boolean)
      .every((part) => clause(part))
  );
}

export const HOST_GRANTABLE_PERMISSIONS = [
  "fs.*",
  "proc.*",
  "state.*",
  "work.*",
  "hermes.*",
  "auth.*",
  "sys.*"
];

const PERMISSION_RE = /^[a-z]+\.[a-z*]+(\.[a-z*]+)?$/;

export interface ManifestValidation {
  ok: boolean;
  reasons: string[];
  incompatible: boolean;
}

export function validateManifest(
  manifest: ModuleManifest,
  hostProtocol: string,
  grantable: string[] = HOST_GRANTABLE_PERMISSIONS
): ManifestValidation {
  const reasons: string[] = [];
  let incompatible = false;
  if (!manifest.id || !/^[a-z0-9-]+$/.test(manifest.id)) {
    reasons.push(`非法模组 id: ${manifest.id}`);
  }
  if (manifest.format !== "esm") {
    reasons.push(`仅支持 esm 格式: ${manifest.format}`);
  }
  if (!manifest.entry) {
    reasons.push("缺少 entry");
  }
  if (manifest.protocolRange && !satisfiesRange(hostProtocol, manifest.protocolRange)) {
    incompatible = true;
    reasons.push(
      `协议不兼容: 宿主 ${hostProtocol} 不满足 ${manifest.protocolRange}`
    );
  }
  const permissions = Array.isArray(manifest.permissions) ? manifest.permissions : [];
  for (const permission of permissions) {
    if (!PERMISSION_RE.test(permission) || !grantable.includes(permission)) {
      reasons.push(`不被允许的权限: ${permission}`);
    }
  }
  return { ok: reasons.length === 0, reasons, incompatible };
}
