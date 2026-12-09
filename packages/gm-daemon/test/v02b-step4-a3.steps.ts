import * as fs from "node:fs";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { RPC, type CageCheck } from "gm-protocol";
import { run as newGameRun } from "../../../platform-modules/flow-new-game/src/index";
import { run as runGameRun } from "../../../platform-modules/flow-run-game/src/index";
import {
  applyProposal as aiEditApplyProposal,
  run as aiEditRun
} from "../../../platform-modules/flow-ai-edit/src/index";
import { workApply } from "../src/work";
import { makeContext, startTestDaemon, type TestDaemon } from "./helpers";

const feature = loadFeature(
  path.join(
    __dirname,
    "..",
    "..",
    "..",
    "笔记",
    "项目文档",
    "changes",
    "2026-12-08-v02-arch",
    "specs",
    "v02b-step4-a3.feature"
  )
);

jest.setTimeout(180000);

let api: TestDaemon;
let runId = "";
let lastPage = "";
let lastUrl = "";
const jobs: string[] = [];

afterEach(async () => {
  for (const jobId of jobs.splice(0)) {
    if (api) {
      await api.rpc(RPC.proc.kill, { jobId, tree: true }).catch(() => undefined);
    }
  }
  if (api) {
    await api.close();
  }
});

function projectDir(): string {
  return path.join(api.projectsDir, "demo");
}

function workDir(id: string): string {
  return path.join(projectDir(), ".gamemagic", "work", id);
}

function allGreen(): CageCheck[] {
  return ([1, 2, 3, 4, 5, 6, 7] as const).map((id) => ({
    id,
    name: String(id),
    ok: true,
    detail: "ok"
  }));
}

async function startPreview(): Promise<string> {
  const result = await runGameRun(makeContext(api, { id: "demo", name: "demo" }));
  jobs.push(result.jobId);
  lastUrl = result.url;
  const page = await fetch(result.url);
  return page.text();
}

async function fetchPreview(): Promise<string> {
  const page = await fetch(lastUrl);
  return page.text();
}

function background(given: any): void {
  given(/^daemon 已在临时端口启动$/, async () => {
    api = await startTestDaemon();
    runId = "";
    lastPage = "";
    lastUrl = "";
  });

  given(/^项目 "([^"]+)" 已存在且可运行$/, async (id: string) => {
    await newGameRun(makeContext(api, { id, name: id, requirement: "做一个方块跳跃游戏" }));
  });

  given(/^副本中已准备新增文字 "([^"]+)"$/, async (text: string) => {
    const ctx = makeContext(api, { id: "demo", name: "demo", requirement: "做一个方块跳跃游戏" });
    const matched = await aiEditRun(ctx, `在页面加一句"${text}"`);
    if (!matched.ok || !matched.proposal) {
      throw new Error(matched.error ?? "未匹配到能力");
    }
    const prepared = await aiEditApplyProposal(ctx, matched.proposal);
    if (!prepared.ok || !prepared.runId) {
      throw new Error(prepared.error ?? "准备新版本失败");
    }
    runId = prepared.runId;
  });
}

defineFeature(feature, (test) => {
  test("用户切换后才加载新版本", ({ given, when, then }) => {
    background(given);

    when(/^用户在切换前运行项目$/, async () => {
      lastPage = await startPreview();
    });

    then(/^预览正文不应包含 "([^"]+)"$/, (text: string) => {
      expect(lastPage).not.toContain(text);
    });

    when(/^用户点击切换到新版本$/, async () => {
      expect(runId.length).toBeGreaterThan(0);
      // The prepared copy is written into the real project only on switch.
      const applied = workApply({ projectId: "demo", runId, checks: allGreen() });
      expect(applied.applied.length).toBeGreaterThan(0);
      lastPage = await fetchPreview();
    });

    then(/^预览正文应包含 "([^"]+)"$/, (text: string) => {
      expect(lastPage).toContain(text);
    });
  });

  test("用户保留当前版本时内容不变", ({ given, when, then, and }) => {
    background(given);

    when(/^用户点击保留当前版本$/, async () => {
      // Keep = do nothing to the real project; the preview stays on the old run.
      lastPage = await startPreview();
    });

    then(/^预览正文不应包含 "([^"]+)"$/, (text: string) => {
      expect(lastPage).not.toContain(text);
    });

    and(/^不应写入 ai\.patch\.applied$/, async () => {
      const events = await api.rpc<any[]>(RPC.state.eventsList, { projectId: "demo" });
      expect(events.some((event) => event.type === "ai.patch.applied")).toBe(false);
    });

    and(/^副本应仍然存在$/, () => {
      expect(fs.existsSync(workDir(runId))).toBe(true);
    });
  });
});
