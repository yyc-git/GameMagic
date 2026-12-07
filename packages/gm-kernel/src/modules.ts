import * as fs from "node:fs";
import * as path from "node:path";
import { LoadedModule, ModuleManifest } from "./types";

export function loadModules(roots: string[]): LoadedModule[] {
  const out: LoadedModule[] = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) {
      continue;
    }
    const names = fs.readdirSync(root).sort();
    for (const name of names) {
      const dir = path.join(root, name);
      const manifestPath = path.join(dir, "module.json");
      if (!fs.existsSync(manifestPath)) {
        continue;
      }
      let manifest: ModuleManifest;
      try {
        manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as ModuleManifest;
      } catch {
        continue;
      }
      if (!manifest.id || !manifest.kind || !manifest.layer || !manifest.entry) {
        continue;
      }
      out.push({ manifest, dir, entry: path.resolve(dir, manifest.entry) });
    }
  }
  out.sort((a, b) => a.manifest.id.localeCompare(b.manifest.id));
  return out;
}
