import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import type { PlatformModuleDefinition } from "gm-protocol";
import { RPC } from "gm-protocol";
import { runModule, type ModuleRunResult } from "../../../../packages/gm-flow-runtime/src/index";
import { loadPlatformRegistry, type PlatformRegistryLoad } from "../../src/platform-registry";
import { makeContext, startTestDaemon, type TestDaemon } from "../helpers";

const feature = loadFeature(path.join(__dirname, "..", "features", "platform-run.feature"));
const repoRoot = path.resolve(__dirname, "../../../..");

let api: TestDaemon | null = null;
let load: PlatformRegistryLoad;
let result: ModuleRunResult | null = null;

afterEach(async () => {
  const jobId = (result?.state.run as { jobId?: string } | undefined)?.jobId;
  if (api && jobId) {
    await api.rpc(RPC.proc.kill, { jobId, tree: true }).catch(() => undefined);
  }
  result = null;
  if (api) {
    await api.close();
    api = null;
  }
});

function definitionOf(id: string): PlatformModuleDefinition {
  const record = load.definitions.get(id);
  if (!record) {
    throw new Error(`未找到模组定义: ${id}`);
  }
  return record.definition;
}

function quoted(text: string): string[] {
  return [...text.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

function background(given: any): void {
  given(/^daemon 已在临时端口启动$/, async () => {
    api = await startTestDaemon();
  });
  given(/^已加载 platform-modules 平台模组定义$/, () => {
    process.env.GM_REPO_ROOT = repoRoot;
    load = loadPlatformRegistry();
  });
  given(/^项目 "([^"]+)" 已通过 platform\.project 创建$/, async (projectId: string) => {
    const created = await runModule(
      definitionOf("platform-project"),
      makeContext(api!, { id: projectId, name: projectId, requirement: "run flow" }),
      { name: projectId, requirement: "run flow" }
    );
    expect(created.ok).toBe(true);
  });
}

defineFeature(feature, (test) => {
  test("run 四步可跑通并返回可访问 URL", ({ given, when, then, and }) => {
    background(given);
    when(
      /^用 "([^"]+)" 的定义运行项目 "([^"]+)"，参数为 (.+)$/,
      async (moduleId: string, projectId: string, paramsText: string) => {
        result = await runModule(
          definitionOf(moduleId),
          makeContext(api!, { id: projectId }),
          JSON.parse(paramsText) as Record<string, unknown>
        );
      }
    );
    then(/^结果应成功$/, () => {
      expect(result?.ok).toBe(true);
    });
    and(/^已执行步骤应为 (.+)$/, (text: string) => {
      const done = result!.steps.filter((step) => step.status === "done").map((step) => step.stepId);
      expect(done).toEqual(quoted(text));
    });
    and(/^冒烟步骤状态应为 "([^"]+)"$/, (status: string) => {
      const step = result!.steps.find((item) => item.stepId === "smoke");
      expect(step?.status).toBe(status);
    });
    and(/^运行结果应可通过 HTTP 访问$/, async () => {
      const url =
        (result!.state.run as { url?: string } | undefined)?.url ??
        (result!.state.reported as { url?: string } | undefined)?.url;
      expect(url).toBeTruthy();
      const res = await fetch(url!);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("<main");
    });
  });

  test("冒烟开启时执行冒烟步骤", ({ given, when, then, and }) => {
    background(given);
    when(
      /^用 "([^"]+)" 的定义运行项目 "([^"]+)"，参数为 (.+)$/,
      async (moduleId: string, projectId: string, paramsText: string) => {
        result = await runModule(
          definitionOf(moduleId),
          makeContext(api!, { id: projectId }),
          JSON.parse(paramsText) as Record<string, unknown>
        );
      }
    );
    then(/^结果应成功$/, () => expect(result?.ok).toBe(true));
    and(/^已执行步骤应为 (.+)$/, (text: string) => {
      const done = result!.steps.filter((step) => step.status === "done").map((step) => step.stepId);
      expect(done).toEqual(quoted(text));
    });
    and(/^运行结果应可通过 HTTP 访问$/, async () => {
      const url = (result!.state.run as { url?: string } | undefined)?.url;
      expect(url).toBeTruthy();
      const res = await fetch(url!);
      expect(res.status).toBe(200);
    });
  });

  test("端口超出范围时不启动进程", ({ given, when, then, and }) => {
    background(given);
    when(
      /^用 "([^"]+)" 的定义运行项目 "([^"]+)"，参数为 (.+)$/,
      async (moduleId: string, projectId: string, paramsText: string) => {
        result = await runModule(
          definitionOf(moduleId),
          makeContext(api!, { id: projectId }),
          JSON.parse(paramsText) as Record<string, unknown>
        );
      }
    );
    then(/^结果应失败$/, () => expect(result?.ok).toBe(false));
    and(/^错误码应为 "([^"]+)"$/, (code: string) => {
      expect(result?.error?.code).toBe(code);
    });
    and(/^不应执行任何步骤$/, () => {
      expect(result?.steps).toEqual([]);
    });
  });
});
