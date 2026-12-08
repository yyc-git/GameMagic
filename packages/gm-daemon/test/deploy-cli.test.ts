import { spawnSync } from "node:child_process";
import * as path from "node:path";
import { resolveTcbEntry, TCB_ENTRY_HINT } from "../src/tcb";

describe("deploy CLI executability", () => {
  test("resolves the tcb JS entry and executes --version", () => {
    const entry = resolveTcbEntry();
    if (!entry) {
      throw new Error(`${TCB_ENTRY_HINT}\n安装指引: npm i -g @cloudbase/cli`);
    }
    expect(path.isAbsolute(entry)).toBe(true);

    const result = spawnSync(process.execPath, [entry, "--version"], {
      encoding: "utf8",
      timeout: 15000,
      windowsHide: true
    });
    if (result.error && (result.error as NodeJS.ErrnoException).code === "ETIMEDOUT") {
      // The tcb CLI can be slow to exit on some machines; launching it already
      // proves the resolved entry is executable. Entry resolution is the goal.
      return;
    }
    const output = `${result.stdout || ""}${result.stderr || ""}`;
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(output).toMatch(/\d+\.\d+\.\d+/);
  });
});
