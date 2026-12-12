import * as fs from "node:fs";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { RPC } from "gm-protocol";
import type { PlatformModuleDefinition } from "gm-protocol";
import { runModule } from "../../../../packages/gm-flow-runtime/src/index";
import { listProjects } from "../../src/core";
import { loadPlatformRegistry, type PlatformRegistryLoad } from "../../src/platform-registry";
import { makeContext, startTestDaemon, type TestDaemon } from "../helpers";

const feature = loadFeature(
  path.join(__dirname, "..", "features", "bug2-placeholder-after-recreate.feature")
);
const repoRoot = path.resolve(__dirname, "../../../..");

let api: TestDaemon | null = null;
let load: PlatformRegistryLoad;

afterEach(async () => {
  if (api) {
    await api.close();
    api = null;
  }
});

function definitionOf(id: string): PlatformModuleDefinition {
  const record = load.definitions.get(id);
  if (!record) {
    throw new Error(`missing definition ${id}`);
  }
  return record.definition;
}

function projectPath(projectId: string, rel: string): string {
  return path.join(api!.projectsDir, projectId, rel);
}

function noPlaceholders(projectId: string, rel = "index.html"): void {
  const html = fs.readFileSync(projectPath(projectId, rel), "utf8");
  expect(html).not.toContain("{{PROJECT_NAME}}");
  expect(html).not.toContain("{{REQUIREMENT}}");
}

function checkpointHtml(projectId: string, index: number): string {
  const task = JSON.parse(
    fs.readFileSync(projectPath(projectId, ".gamemagic/task.json"), "utf8")
  ) as { checkpoints: Array<{ seq: number; label: string }> };
  const checkpoint = task.checkpoints[index];
  expect(checkpoint).toBeTruthy();
  return fs.readFileSync(
    projectPath(projectId, `.gamemagic/checkpoints/${checkpoint.seq}-${checkpoint.label}/index.html`),
    "utf8"
  );
}

async function runProject(projectId: string): Promise<void> {
  const result = await runModule(
    definitionOf("platform-project"),
    makeContext(api!, { id: projectId, name: projectId, requirement: "测试需求" }),
    { name: projectId, requirement: "测试需求" }
  );
  expect(result.ok).toBe(true);
}

function revoked(projectId: string): boolean {
  try {
    return (
      JSON.parse(fs.readFileSync(projectPath(projectId, ".gamemagic/config.json"), "utf8")) as {
        revoked?: boolean;
      }
    ).revoked === true;
  } catch {
    return false;
  }
}

defineFeature(feature, (test) => {
  test("新建并撤销到基线后不含占位符", ({ given, when, then, and }) => {
    given(/^daemon 已在临时端口启动$/, async () => {
      api = await startTestDaemon();
    });

    given(/^已加载 platform-project 定义$/, () => {
      process.env.GM_REPO_ROOT = repoRoot;
      load = loadPlatformRegistry();
    });

    when(/^用 platform-project 新建项目 "([^"]+)"$/, async (projectId: string) => {
      await runProject(projectId);
    });

    then(/^项目 "([^"]+)" 的 index\.html 不含占位符$/, (projectId: string) => {
      noPlaceholders(projectId);
    });

    and(/^项目 "([^"]+)" 的第一个检查点不含占位符$/, (projectId: string) => {
      const html = checkpointHtml(projectId, 0);
      expect(html).not.toContain("{{PROJECT_NAME}}");
      expect(html).not.toContain("{{REQUIREMENT}}");
    });

    when(/^为项目 "([^"]+)" 推进一个检查点并撤销$/, async (projectId: string) => {
      await api!.rpc(RPC.state.advance, { projectId });
      // Creation leaves two checkpoints (init + scaffold), so undoing back to
      // the scaffolded baseline takes more than one step.
      let res = await api!.rpc<{ task: { cursor: number } }>(RPC.state.undo, { projectId });
      while (res.task.cursor > 0) {
        res = await api!.rpc<{ task: { cursor: number } }>(RPC.state.undo, { projectId });
      }
      expect(res.task.cursor).toBe(0);
    });

    then(/^撤销后项目 "([^"]+)" 的 index\.html 不含占位符$/, (projectId: string) => {
      noPlaceholders(projectId);
    });

    and(/^项目 "([^"]+)" 仍在项目列表中$/, (projectId: string) => {
      expect(listProjects().some((item) => item.id === projectId)).toBe(true);
    });
  });

  test("同名重建旧 revoked 项目后不含占位符", ({ given, when, then, and }) => {
    const projectId = "bug2-rebuild";

    given(/^daemon 已在临时端口启动$/, async () => {
      api = await startTestDaemon();
    });

    given(/^已加载 platform-project 定义$/, () => {
      process.env.GM_REPO_ROOT = repoRoot;
      load = loadPlatformRegistry();
    });

    given(
      /^已存在 revoked 的旧项目 "([^"]+)" 且含旧文件 "([^"]+)"$/,
      (id: string, stale: string) => {
        const dir = path.join(api!.projectsDir, id);
        fs.mkdirSync(path.join(dir, ".gamemagic", "checkpoints", "1-old"), { recursive: true });
        fs.writeFileSync(path.join(dir, "index.html"), "{{PROJECT_NAME}} old", "utf8");
        fs.writeFileSync(path.join(dir, stale), "stale", "utf8");
        fs.writeFileSync(
          path.join(dir, ".gamemagic", "config.json"),
          JSON.stringify({ id, name: id, revoked: true }),
          "utf8"
        );
        fs.writeFileSync(
          path.join(dir, ".gamemagic", "task.json"),
          JSON.stringify({
            steps: ["old"],
            index: 0,
            checkpoints: [{ seq: 1, step: 0, label: "old" }],
            cursor: 0
          }),
          "utf8"
        );
        expect(revoked(id)).toBe(true);
      }
    );

    when(/^用 platform-project 重建同名项目 "([^"]+)"$/, async (id: string) => {
      await runProject(id);
    });

    then(/^项目 "([^"]+)" 的 index\.html 不含占位符$/, (id: string) => {
      noPlaceholders(id);
    });

    and(/^旧文件 "([^"]+)" 不应存在$/, (stale: string) => {
      expect(fs.existsSync(projectPath(projectId, stale))).toBe(false);
    });

    and(/^项目 "([^"]+)" 仍在项目列表中$/, (id: string) => {
      expect(listProjects().some((item) => item.id === id)).toBe(true);
    });

    and(/^项目 "([^"]+)" 的 config\.revoked 不为 true$/, (id: string) => {
      expect(revoked(id)).toBe(false);
    });
  });
});
