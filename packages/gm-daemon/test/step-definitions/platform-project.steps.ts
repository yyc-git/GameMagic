import * as fs from "node:fs";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import type { PlatformModuleDefinition, PlatformModuleStep } from "gm-protocol";
import { RPC } from "gm-protocol";
import {
  executeSteps,
  runModule,
  validateDefinition,
  type DefinitionValidation,
  type ModuleRunResult
} from "../../../../packages/gm-flow-runtime/src/index";
import {
  loadPlatformRegistry,
  type PlatformRegistryLoad
} from "../../src/platform-registry";
import { makeContext, startTestDaemon, type TestDaemon } from "../helpers";

const feature = loadFeature(path.join(__dirname, "..", "features", "platform-project.feature"));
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
    throw new Error(`未找到模组定义: ${id}`);
  }
  return record.definition;
}

function custom(steps: PlatformModuleStep[]): PlatformModuleDefinition {
  return {
    schemaVersion: 1,
    id: "custom",
    kind: "platform.project",
    version: "0.3.0",
    label: "custom",
    entry: "",
    protocolRange: "^0.2.0",
    layer: "platform",
    steps
  };
}

function quoted(text: string): string[] {
  return [...text.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

defineFeature(feature, (test) => {
  test("project 四步按 op 顺序执行", ({ given, when, then, and }) => {
    let result: ModuleRunResult;

    given(/^daemon 已在临时端口启动$/, async () => {
      api = await startTestDaemon();
    });
    given(/^已加载 platform-modules 平台模组定义$/, () => {
      process.env.GM_REPO_ROOT = repoRoot;
      load = loadPlatformRegistry();
    });
    when(
      /^用 "([^"]+)" 的定义运行项目 "([^"]+)"，参数为 (.+)$/,
      async (moduleId: string, projectId: string, paramsText: string) => {
        const params = JSON.parse(paramsText) as Record<string, unknown>;
        result = await runModule(
          definitionOf(moduleId),
          makeContext(api!, {
            id: projectId,
            name: String(params.name ?? projectId),
            requirement: String(params.requirement ?? "")
          }),
          params
        );
      }
    );
    then(/^结果应成功$/, () => {
      expect(result.ok).toBe(true);
      expect(result.error).toBeUndefined();
    });
    and(/^已执行步骤应为 (.+)$/, (text: string) => {
      const expected = quoted(text);
      const done = result.steps.filter((step) => step.status === "done").map((step) => step.stepId);
      expect(done).toEqual(expected);
    });
    and(/^每个步骤结果都应包含 ok、stepId 与 detail$/, () => {
      for (const step of result.steps) {
        expect(step).toHaveProperty("ok");
        expect(step).toHaveProperty("stepId");
        expect(step).toHaveProperty("detail");
      }
    });
    and(/^项目 "([^"]+)" 的 index\.html 不含占位符$/, (projectId: string) => {
      const html = fs.readFileSync(path.join(api!.projectsDir, projectId, "index.html"), "utf8");
      expect(html).not.toMatch(/\{\{[A-Z_]+\}\}/);
    });
    and(/^项目 "([^"]+)" 应包含文件 (.+)$/, (projectId: string, text: string) => {
      for (const file of quoted(text)) {
        expect(fs.existsSync(path.join(api!.projectsDir, projectId, file))).toBe(true);
      }
    });
    and(/^项目 "([^"]+)" 应有至少 (\d+) 个检查点$/, async (projectId: string) => {
      const checkpoints = await api!.rpc<unknown[]>(RPC.state.checkpoints, { projectId });
      expect(checkpoints.length).toBeGreaterThanOrEqual(1);
    });
  });

  test("缺少必填参数时不执行任何步骤", ({ given, when, then, and }) => {
    let result: ModuleRunResult;

    given(/^daemon 已在临时端口启动$/, async () => {
      api = await startTestDaemon();
    });
    given(/^已加载 platform-modules 平台模组定义$/, () => {
      process.env.GM_REPO_ROOT = repoRoot;
      load = loadPlatformRegistry();
    });
    when(
      /^用 "([^"]+)" 的定义运行项目 "([^"]+)"，参数为 (.+)$/,
      async (moduleId: string, projectId: string, paramsText: string) => {
        const params = JSON.parse(paramsText) as Record<string, unknown>;
        result = await runModule(
          definitionOf(moduleId),
          makeContext(api!, { id: projectId }),
          params
        );
      }
    );
    then(/^结果应失败$/, () => {
      expect(result.ok).toBe(false);
    });
    and(/^错误码应为 "([^"]+)"$/, (code: string) => {
      expect(result.error?.code).toBe(code);
    });
    and(/^不应执行任何步骤$/, () => {
      expect(result.steps).toEqual([]);
    });
  });

  test("参数超长时被拒绝", ({ given, when, then, and }) => {
    let result: ModuleRunResult;
    given(/^daemon 已在临时端口启动$/, async () => {
      api = await startTestDaemon();
    });
    given(/^已加载 platform-modules 平台模组定义$/, () => {
      process.env.GM_REPO_ROOT = repoRoot;
      load = loadPlatformRegistry();
    });
    when(
      /^用 "([^"]+)" 的定义运行项目 "([^"]+)"，参数为 (.+)$/,
      async (moduleId: string, projectId: string, paramsText: string) => {
        const params = JSON.parse(paramsText) as Record<string, unknown>;
        result = await runModule(definitionOf(moduleId), makeContext(api!, { id: projectId }), params);
      }
    );
    then(/^结果应失败$/, () => expect(result.ok).toBe(false));
    and(/^错误码应为 "([^"]+)"$/, (code: string) => expect(result.error?.code).toBe(code));
  });

  test("参数类型错误时被拒绝", ({ given, when, then, and }) => {
    let result: ModuleRunResult;
    given(/^daemon 已在临时端口启动$/, async () => {
      api = await startTestDaemon();
    });
    given(/^已加载 platform-modules 平台模组定义$/, () => {
      process.env.GM_REPO_ROOT = repoRoot;
      load = loadPlatformRegistry();
    });
    when(
      /^用 "([^"]+)" 的定义运行项目 "([^"]+)"，参数为 (.+)$/,
      async (moduleId: string, projectId: string, paramsText: string) => {
        const params = JSON.parse(paramsText) as Record<string, unknown>;
        result = await runModule(definitionOf(moduleId), makeContext(api!, { id: projectId }), params);
      }
    );
    then(/^结果应失败$/, () => expect(result.ok).toBe(false));
    and(/^错误码应为 "([^"]+)"$/, (code: string) => expect(result.error?.code).toBe(code));
  });

  test("未知参数被拒绝", ({ given, when, then, and }) => {
    let result: ModuleRunResult;
    given(/^daemon 已在临时端口启动$/, async () => {
      api = await startTestDaemon();
    });
    given(/^已加载 platform-modules 平台模组定义$/, () => {
      process.env.GM_REPO_ROOT = repoRoot;
      load = loadPlatformRegistry();
    });
    when(
      /^用 "([^"]+)" 的定义运行项目 "([^"]+)"，参数为 (.+)$/,
      async (moduleId: string, projectId: string, paramsText: string) => {
        const params = JSON.parse(paramsText) as Record<string, unknown>;
        result = await runModule(definitionOf(moduleId), makeContext(api!, { id: projectId }), params);
      }
    );
    then(/^结果应失败$/, () => expect(result.ok).toBe(false));
    and(/^错误码应为 "([^"]+)"$/, (code: string) => expect(result.error?.code).toBe(code));
  });

  test("缺少 kind 的定义在加载时被拒绝", ({ given, when, then, and }) => {
    let validation: DefinitionValidation;
    given(/^daemon 已在临时端口启动$/, async () => {
      api = await startTestDaemon();
    });
    given(/^已加载 platform-modules 平台模组定义$/, () => {
      process.env.GM_REPO_ROOT = repoRoot;
      load = loadPlatformRegistry();
    });
    when(/^校验一个定义：缺少 kind$/, () => {
      validation = validateDefinition({
        steps: [{ id: "a", title: "a", op: "run.report" }]
      });
    });
    then(/^校验应失败$/, () => expect(validation.ok).toBe(false));
    and(/^校验错误码应为 "([^"]+)"$/, (code: string) => {
      expect(validation.code).toBe(code);
    });
    and(/^校验错误应包含路径 "([^"]+)"$/, (expectedPath: string) => {
      expect(validation.errors.map((error) => error.path)).toContain(expectedPath);
    });
  });

  test("缺少 steps 的定义在加载时被拒绝", ({ given, when, then, and }) => {
    let validation: DefinitionValidation;
    given(/^daemon 已在临时端口启动$/, async () => {
      api = await startTestDaemon();
    });
    given(/^已加载 platform-modules 平台模组定义$/, () => {
      process.env.GM_REPO_ROOT = repoRoot;
      load = loadPlatformRegistry();
    });
    when(/^校验一个定义：缺少 steps$/, () => {
      validation = validateDefinition({ kind: "platform.project" });
    });
    then(/^校验应失败$/, () => expect(validation.ok).toBe(false));
    and(/^校验错误码应为 "([^"]+)"$/, (code: string) => {
      expect(validation.code).toBe(code);
    });
    and(/^校验错误应包含路径 "([^"]+)"$/, (expectedPath: string) => {
      expect(validation.errors.map((error) => error.path)).toContain(expectedPath);
    });
  });

  test("未知 op 的定义在加载时被拒绝", ({ given, when, then, and }) => {
    let validation: DefinitionValidation;
    given(/^daemon 已在临时端口启动$/, async () => {
      api = await startTestDaemon();
    });
    given(/^已加载 platform-modules 平台模组定义$/, () => {
      process.env.GM_REPO_ROOT = repoRoot;
      load = loadPlatformRegistry();
    });
    when(/^校验一个定义：步骤 op 为 "([^"]+)"$/, (op: string) => {
      validation = validateDefinition({
        kind: "platform.project",
        steps: [{ id: "a", title: "a", op }]
      });
    });
    then(/^校验应失败$/, () => expect(validation.ok).toBe(false));
    and(/^校验错误码应为 "([^"]+)"$/, (code: string) => {
      expect(validation.code).toBe(code);
    });
    and(/^校验错误应包含路径 "([^"]+)"$/, (expectedPath: string) => {
      expect(validation.errors.map((error) => error.path)).toContain(expectedPath);
    });
  });

  test("执行器遇到未知 op 必须报错而不是跳过", ({ given, when, then, and }) => {
    let result: ModuleRunResult;
    given(/^daemon 已在临时端口启动$/, async () => {
      api = await startTestDaemon();
    });
    given(/^已加载 platform-modules 平台模组定义$/, () => {
      process.env.GM_REPO_ROOT = repoRoot;
      load = loadPlatformRegistry();
    });
    when(/^直接执行一个含未知 op "([^"]+)" 的步骤列表$/, async (op: string) => {
      const definition = custom([
        { id: "before", title: "before", op: "project.validate", required: true },
        { id: "bad", title: "bad", op, required: true },
        { id: "after", title: "after", op: "run.report", required: true }
      ]);
      result = await executeSteps(definition, makeContext(api!, { id: "unknown-op" }), {
        name: "n",
        requirement: "r",
        url: "http://127.0.0.1:1/"
      });
    });
    then(/^执行结果错误码应为 "([^"]+)"$/, (code: string) => {
      expect(result.error?.code).toBe(code);
    });
    and(/^已执行步骤不应包含 "([^"]+)"$/, (stepId: string) => {
      expect(result.steps.map((step) => step.stepId)).not.toContain(stepId);
    });
  });

  test("步骤失败会中止后续步骤并回报失败步骤", ({ given, when, then, and }) => {
    let result: ModuleRunResult;
    given(/^daemon 已在临时端口启动$/, async () => {
      api = await startTestDaemon();
    });
    given(/^已加载 platform-modules 平台模组定义$/, () => {
      process.env.GM_REPO_ROOT = repoRoot;
      load = loadPlatformRegistry();
    });
    when(/^运行一个脚手架检查会失败的自定义定义$/, async () => {
      const definition = custom([
        { id: "validate-input", title: "validate", op: "project.validate", required: true },
        {
          id: "instantiate",
          title: "instantiate",
          op: "asset.instantiate",
          required: true,
          params: { asset: "template.GameScaffold", replace: ["PROJECT_NAME", "REQUIREMENT"] }
        },
        {
          id: "verify-scaffold",
          title: "verify",
          op: "project.verifyScaffold",
          required: true,
          params: { files: ["missing.txt"] }
        },
        { id: "commit", title: "commit", op: "project.commit", required: true }
      ]);
      result = await runModule(definition, makeContext(api!, { id: "broken" }), {
        name: "broken",
        requirement: "verify failure"
      });
    });
    then(/^结果应失败$/, () => expect(result.ok).toBe(false));
    and(/^failedStep 应为 "([^"]+)"$/, (stepId: string) => {
      expect(result.failedStep).toBe(stepId);
    });
    and(/^错误码应为 "([^"]+)"$/, (code: string) => {
      expect(result.error?.code).toBe(code);
    });
    and(/^已执行步骤不应包含 "([^"]+)"$/, (stepId: string) => {
      expect(result.steps.map((step) => step.stepId)).not.toContain(stepId);
    });
  });

  test("required 为 false 的步骤失败不中止流程", ({ given, when, then, and }) => {
    let result: ModuleRunResult;
    given(/^daemon 已在临时端口启动$/, async () => {
      api = await startTestDaemon();
    });
    given(/^已加载 platform-modules 平台模组定义$/, () => {
      process.env.GM_REPO_ROOT = repoRoot;
      load = loadPlatformRegistry();
    });
    when(/^执行一个可选步骤会失败的定义$/, async () => {
      const definition = custom([
        {
          id: "optional-bad",
          title: "optional",
          op: "health.check",
          required: false,
          timeoutMs: 200
        },
        { id: "final", title: "final", op: "run.report", required: true }
      ]);
      result = await runModule(definition, makeContext(api!, { id: "optional" }), {
        url: "http://127.0.0.1:1/"
      });
    });
    then(/^结果应成功$/, () => expect(result.ok).toBe(true));
    and(/^可选步骤状态应为 "([^"]+)"$/, (status: string) => {
      const step = result.steps.find((item) => item.stepId === "optional-bad");
      expect(step?.status).toBe(status);
    });
    and(/^警告数量应为 (\d+)$/, (count: string) => {
      expect(result.warnings).toHaveLength(Number(count));
    });
    and(/^已执行步骤应包含 "([^"]+)"$/, (stepId: string) => {
      expect(result.steps.map((step) => step.stepId)).toContain(stepId);
    });
  });
});
