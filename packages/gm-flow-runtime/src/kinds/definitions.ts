import * as fs from "node:fs";
import * as path from "node:path";
import type { PlatformModuleDefinition } from "gm-protocol";
import { mergeModuleDefinition } from "../definition";

function readJson(file: string): Record<string, unknown> | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function repoRoot(): string {
  return process.env.GM_REPO_ROOT ?? process.cwd();
}

/**
 * Resolve a platform module definition from disk by its package directory
 * name. The runtime owns execution, so it needs the behaviour definition
 * (`src/module.json`) merged with the package identity (`module.json`). No
 * hand-written module code is involved: this is the "modules are pure JSON"
 * contract.
 */
export function loadKindDefinition(
  moduleId: string,
  root: string = repoRoot()
): PlatformModuleDefinition | undefined {
  const dir = path.join(root, "platform-modules", moduleId);
  const rootManifest = readJson(path.join(dir, "module.json"));
  if (!rootManifest) {
    return undefined;
  }
  const source = readJson(path.join(dir, "src", "module.json")) ?? {};
  return mergeModuleDefinition(rootManifest, source, moduleId);
}
