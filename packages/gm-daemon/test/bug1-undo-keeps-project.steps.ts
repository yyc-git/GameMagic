import * as fs from "node:fs";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { RPC } from "gm-protocol";
import { listProjects } from "../src/core";
import { startTestDaemon, type TestDaemon } from "./helpers";

const feature = loadFeature(path.join(__dirname, "..", "..", "..", "specs", "bug1-undo-keeps-project.feature"));
const projectId = "bug1-demo";

let api: TestDaemon | null = null;

afterEach(async () => {
  if (api) {
    await api.close();
    api = null;
  }
});

function projectDir(): string {
  return path.join(api!.projectsDir, projectId);
}

function indexFile(): string {
  return path.join(projectDir(), "index.html");
}

function configFile(): string {
  return path.join(projectDir(), ".gamemagic", "config.json");
}

function revoked(): boolean {
  try {
    return JSON.parse(fs.readFileSync(configFile(), "utf8")).revoked === true;
  } catch {
    return false;
  }
}

async function setupProject(): Promise<void> {
  api = await startTestDaemon();
  fs.mkdirSync(path.join(projectDir(), ".gamemagic"), { recursive: true });
  fs.writeFileSync(indexFile(), "baseline", "utf8");
  fs.writeFileSync(configFile(), JSON.stringify({ id: projectId, name: projectId }), "utf8");

  const baseline = await api.rpc<{ seq: number; label: string }>(RPC.state.snapshot, {
    projectId,
    label: "baseline",
    step: 0
  });
  fs.writeFileSync(indexFile(), "next", "utf8");
  const next = await api.rpc<{ seq: number; label: string }>(RPC.state.snapshot, {
    projectId,
    label: "next",
    step: 1
  });
  await api.rpc(RPC.state.taskPut, {
    projectId,
    task: {
      steps: ["s0", "s1"],
      index: 1,
      checkpoints: [
        { seq: baseline.seq, step: 0, label: baseline.label },
        { seq: next.seq, step: 1, label: next.label }
      ],
      cursor: 1
    }
  });
}

async function undoToBaseline(): Promise<void> {
  const result = await api!.rpc<{ task: { cursor: number } }>(RPC.state.undo, { projectId });
  expect(result.task.cursor).toBe(0);
}

defineFeature(feature, (test) => {
  test("撤销到基线后项目仍可见且不能再撤销", ({ given, when, then, and }) => {
    let errorCode = "";

    given(/^daemon 已在临时端口启动$/, async () => {
      await setupProject();
      expect(api!.port).toBeGreaterThan(0);
    });

    given(/^项目 "([^"]+)" 有基线检查点与后续检查点$/, (id: string) => {
      expect(id).toBe(projectId);
    });

    when(/^调用 state\.undo 回退到基线$/, async () => {
      await undoToBaseline();
    });

    then(/^index\.html 应为基线快照内容$/, () => {
      expect(fs.readFileSync(indexFile(), "utf8")).toBe("baseline");
    });

    and(/^项目 "([^"]+)" 的 config\.revoked 不为 true$/, (id: string) => {
      expect(id).toBe(projectId);
      expect(revoked()).toBe(false);
    });

    and(/^项目 "([^"]+)" 仍在项目列表中$/, (id: string) => {
      expect(listProjects().some((item) => item.id === id)).toBe(true);
    });

    when(/^再次调用 state\.undo$/, async () => {
      const res = await api!.rpcRaw(RPC.state.undo, { projectId });
      errorCode = res.json.ok ? "" : res.json.error?.code ?? "";
    });

    then(/^应返回错误码 "([^"]+)"$/, (code: string) => {
      expect(errorCode).toBe(code);
    });
  });

  test("撤销到基线后仍可重做", ({ given, when, then, and }) => {
    given(/^daemon 已在临时端口启动$/, async () => {
      await setupProject();
      expect(api!.port).toBeGreaterThan(0);
    });

    given(/^项目 "([^"]+)" 有基线检查点与后续检查点$/, (id: string) => {
      expect(id).toBe(projectId);
    });

    given(/^调用 state\.undo 回退到基线$/, async () => {
      await undoToBaseline();
      expect(fs.readFileSync(indexFile(), "utf8")).toBe("baseline");
    });

    when(/^调用 state\.redo$/, async () => {
      await api!.rpc(RPC.state.redo, { projectId });
    });

    then(/^index\.html 应恢复为后续检查点内容$/, () => {
      expect(fs.readFileSync(indexFile(), "utf8")).toBe("next");
    });

    and(/^项目 "([^"]+)" 仍在项目列表中$/, (id: string) => {
      expect(listProjects().some((item) => item.id === id)).toBe(true);
    });
  });
});
