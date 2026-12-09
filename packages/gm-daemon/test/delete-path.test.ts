import * as fs from "node:fs";
import * as path from "node:path";
import { run as newGameRun } from "../../../platform-modules/flow-new-game/src/index";
import { cageAndApply, makePatch } from "../src/cage";
import { workCreate } from "../src/work";
import { makeContext, startTestDaemon, type TestDaemon } from "./helpers";

/**
 * N1 (redo of the C1 #2 blocker): deletions must never bypass the cage by
 * living only in the work-copy diff. `work.apply` only writes paths the patch
 * explicitly declared, so a patch that "declares A" cannot smuggle a delete B.
 */
describe("N1 delete path cannot bypass the cage", () => {
  let api: TestDaemon | null = null;

  afterEach(async () => {
    if (api) {
      await api.close();
      api = null;
    }
  });

  test("patch declaring only index.html cannot smuggle a README.md deletion", async () => {
    api = await startTestDaemon();
    await newGameRun(makeContext(api, { id: "demo", name: "demo", requirement: "x" }));

    const created = workCreate({ projectId: "demo" });
    const runId = created.runId;
    const realReadme = path.join(api.projectsDir, "demo", "README.md");
    expect(fs.existsSync(realReadme)).toBe(true);

    // Delete README only inside the work copy: the diff will report it deleted.
    fs.rmSync(path.join(created.baseDir, "README.md"), { force: true });

    const html = fs.readFileSync(path.join(created.baseDir, "index.html"), "utf8");
    let code = "";
    let message = "";
    try {
      await cageAndApply({
        projectId: "demo",
        runId,
        spec: {
          scope: ["index.html"],
          mechanismPaths: [],
          dependenciesLocked: true,
          mustTouch: ["index.html"],
          runtime: { path: "index.html", selector: "body" }
        },
        // NOTE: README.md is intentionally absent from the patch.
        patch: makePatch({ "index.html": `${html}\n<!-- scoped change -->\n` })
      });
    } catch (err) {
      code = (err as { code?: string }).code ?? "";
      message = err instanceof Error ? err.message : String(err);
    }

    expect(code).toBe("E_CAGE_REQUIRED");
    expect(message).toContain("README.md");
    // The real project still has the file: the undeclared delete was refused.
    expect(fs.existsSync(realReadme)).toBe(true);
  });
});
