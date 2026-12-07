import { spawnSync } from "node:child_process";
import * as path from "node:path";

const flowDeploy = require(
  path.join(__dirname, "..", "..", "..", "platform-modules", "flow-deploy", "index.js")
) as {
  resolveTcbEntry: () => string | null;
  TCB_ENTRY_HINT: string;
};

describe("deploy CLI executability", () => {
  test("resolves the tcb JS entry and executes --version", () => {
    const entry = flowDeploy.resolveTcbEntry();
    if (!entry) {
      throw new Error(`${flowDeploy.TCB_ENTRY_HINT}\n安装指引: npm i -g @cloudbase/cli`);
    }
    expect(path.isAbsolute(entry)).toBe(true);

    const result = spawnSync(process.execPath, [entry, "--version"], {
      encoding: "utf8",
      timeout: 30000,
      windowsHide: true
    });
    const output = `${result.stdout || ""}${result.stderr || ""}`;
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(output).toMatch(/\d+\.\d+\.\d+/);
  });
});
