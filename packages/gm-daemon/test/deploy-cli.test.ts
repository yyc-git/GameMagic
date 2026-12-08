import { spawnSync } from "node:child_process";
import * as path from "node:path";
import { resolveTcbEntry } from "../src/tcb";
import { createTcbStub, type TcbStub } from "./tcb-stub";

describe("deploy CLI executability", () => {
  let stub: TcbStub | null = null;

  afterEach(() => {
    if (stub) {
      stub.cleanup();
      stub = null;
    }
  });

  test("resolves an executable tcb JS entry and runs --version", () => {
    // Hermetic: use the in-repo stub instead of depending on a globally
    // installed @cloudbase/cli (audit #0-13).
    stub = createTcbStub();
    const entry = resolveTcbEntry();
    expect(entry).toBeTruthy();
    expect(path.isAbsolute(entry as string)).toBe(true);

    const result = spawnSync(process.execPath, [entry as string, "--version"], {
      encoding: "utf8",
      timeout: 15000,
      windowsHide: true,
      shell: false
    });
    const output = `${result.stdout || ""}${result.stderr || ""}`;
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(output).toMatch(/\d+\.\d+\.\d+/);
  });
});
