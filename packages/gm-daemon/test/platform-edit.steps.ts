import * as fs from "node:fs";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import type { PlatformModuleDefinition, WorkDiffResult } from "gm-protocol";
import { RPC } from "gm-protocol";
import { applyProposalToHtml } from "../../../platform-modules/flow-ai-edit/src/capability";
import { runModule, type ModuleRunResult } from "../../../packages/gm-flow-runtime/src/index";
import { loadPlatformRegistry, type PlatformRegistryLoad } from "../src/platform-registry";
import { makeContext, startTestDaemon, type TestDaemon } from "./helpers";

const feature = loadFeature(path.join(__dirname, "..", "..", "..", "specs", "platform-edit.feature"));
const repoRoot = path.resolve(__dirname, "../../..");

let api: TestDaemon | null = null;
let load: PlatformRegistryLoad;
let result: ModuleRunResult | null = null;
let editModule: any;
let persistedRunId = "";
let appliedResult: any;

/** Load a brand-new module instance so in-memory Maps are always empty. */
function freshEditModule(): any {
  jest.resetModules();
  return require("../../../platform-modules/platform-edit/src");
}

afterEach(async () => {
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

function proposalFor(text: string): Record<string, unknown> {
  return {
    capabilityId: "add-index-text",
    name: "add-index-text",
    params: { text },
    target: { file: "index.html", selector: "main", op: "append" },
    preview: `<div class="gm-desc" data-gm-ai="added">${text}</div>`
  };
}

function renderedWith(baseline: string, proposal: Record<string, unknown>): string {
  const output = applyProposalToHtml(
    baseline,
    proposal as unknown as Parameters<typeof applyProposalToHtml>[1]
  );
  if (!output.ok) {
    throw new Error(String((output as unknown as { error: string }).error));
  }
  return (output as unknown as { html: string }).html;
}

function projectFile(projectId: string, rel: string): string {
  return path.join(api!.projectsDir, projectId, rel);
}

function reviewDefinition(stepId: string, op: string): PlatformModuleDefinition {
  return {
    schemaVersion: 1,
    id: "review-only",
    kind: "platform.edit",
    version: "0.3.0",
    label: "review-only",
    entry: "",
    protocolRange: "^0.2.0",
    layer: "platform",
    steps: [{ id: stepId, title: stepId, op, required: true }]
  };
}

async function runReview(
  projectId: string,
  stepId: string,
  op: string,
  state: Record<string, unknown>
): Promise<ModuleRunResult> {
  return runModule(
    reviewDefinition(stepId, op),
    makeContext(api!, { id: projectId }),
    {},
    { initialState: state }
  );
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
      makeContext(api!, { id: projectId, name: projectId, requirement: "edit flow" }),
      { name: projectId, requirement: "edit flow" }
    );
    expect(created.ok).toBe(true);
  });
}

defineFeature(feature, (test) => {
  test("edit 八步可跑通并应用真实改动", ({ given, when, then, and }) => {
    background(given);
    when(
      /^用 "([^"]+)" 的定义改进项目 "([^"]+)"，参数为 (.+)$/,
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
    and(/^产物断言应落在渲染后页面$/, () => {
      const rendered = result!.state.rendered as
        | { text?: string; url?: string; html?: string }
        | undefined;
      expect(rendered?.url).toBeTruthy();
      expect(rendered?.text).toContain("新内容");
      expect(rendered?.html).toContain('data-gm-ai="added"');
    });
    and(/^真项目页面应包含 "([^"]+)"$/, (text: string) => {
      const html = fs.readFileSync(projectFile("demo", "index.html"), "utf8");
      expect(html).toContain(text);
    });
    and(/^结果应明确记录测试未验证$/, () => {
      const reviewCode = result!.state.reviewCode as { testVerified?: boolean };
      expect(reviewCode.testVerified).toBe(false);
      const step = result!.steps.find((item) => item.stepId === "review-code");
      expect((step?.detail as { testVerified?: boolean } | undefined)?.testVerified).toBe(false);
    });
  });

  test("proposal 产生后重建上下文仍可 apply", ({ given, when, then, and }) => {
    background(given);
    when(
      /^用模块接口为项目 "([^"]+)" 生成提案 "([^"]+)" 然后重建模块上下文$/,
      async (projectId: string, prompt: string) => {
        const ctx = makeContext(api!, { id: projectId, requirement: "edit flow" });
        const first = freshEditModule();
        const proposed = await first.run(ctx, prompt);
        expect(proposed.ok).toBe(true);
        const created = await first.applyProposal(ctx, proposed.proposal);
        expect(created.ok).toBe(true);
        persistedRunId = created.runId ?? "";
        expect(persistedRunId).not.toBe("");
        // Simulate a page refresh: drop all module-level state.
        editModule = freshEditModule();
      }
    );
    then(/^提案应持久化在副本中$/, () => {
      const file = path.join(
        api!.projectsDir,
        "demo",
        ".gamemagic",
        "work",
        persistedRunId,
        ".gamemagic",
        "proposal.json"
      );
      expect(fs.existsSync(file)).toBe(true);
    });
    and(/^用重建后的模块应用该副本应成功$/, async () => {
      const ctx = makeContext(api!, { id: "demo", requirement: "edit flow" });
      const applied = await editModule.apply(ctx, persistedRunId);
      expect(applied.ok).toBe(true);
      expect(applied.blockedAt ?? null).toBeNull();
    });
    and(/^真项目页面应包含 "([^"]+)"$/, (text: string) => {
      const html = fs.readFileSync(projectFile("demo", "index.html"), "utf8");
      expect(html).toContain(text);
    });
  });

  test("被笼子拦下时 apply 返回具体检查序号", ({ given, when, then, and }) => {
    background(given);
    when(
      /^用模块接口为项目 "([^"]+)" 生成提案 "([^"]+)" 后破坏副本的 body 再 apply$/,
      async (projectId: string, prompt: string) => {
        const ctx = makeContext(api!, { id: projectId, requirement: "edit flow" });
        const mod = freshEditModule();
        const proposed = await mod.run(ctx, prompt);
        expect(proposed.ok).toBe(true);
        const created = await mod.applyProposal(ctx, proposed.proposal);
        expect(created.ok).toBe(true);
        persistedRunId = created.runId ?? "";
        const read = await api!.rpc<{ content: string }>(RPC.fs.read, {
          ref: { root: "work", projectId, runId: persistedRunId, path: "index.html" }
        });
        await api!.rpc(RPC.fs.write, {
          ref: { root: "work", projectId, runId: persistedRunId, path: "index.html" },
          content: read.content.replace(/body/g, "b0dy")
        });
        appliedResult = await mod.apply(ctx, persistedRunId);
      }
    );
    then(/^结果应失败$/, () => expect(appliedResult.ok).toBe(false));
    and(/^结果应带第 6 道检查序号$/, () => {
      expect(appliedResult.blockedAt).toBe(6);
      expect(Array.isArray(appliedResult.checks)).toBe(true);
    });
  });

  test("A2 越界改动被审核拦下且真项目不变", ({ given, when, then, and }) => {
    background(given);
    when(/^准备一个额外改动了标题的副本并只运行 review\.adapt$/, async () => {
      const baseline = fs.readFileSync(projectFile("demo", "index.html"), "utf8");
      const proposal = proposalFor("新内容");
      const created = await api!.rpc<{ runId: string }>(RPC.work.create, { projectId: "demo" });
      const expected = renderedWith(baseline, proposal);
      const tampered = expected.replace(/<title>[^<]*<\/title>/, "<title>hacked</title>");
      await api!.rpc(RPC.fs.write, {
        ref: { root: "work", projectId: "demo", runId: created.runId, path: "index.html" },
        content: tampered
      });
      result = await runReview("demo", "review-adapt", "review.adapt", {
        proposal,
        runId: created.runId
      });
    });
    then(/^结果应失败$/, () => expect(result?.ok).toBe(false));
    and(/^failedStep 应为 "([^"]+)"$/, (stepId: string) => {
      expect(result?.failedStep).toBe(stepId);
    });
    and(/^错误码应为 "([^"]+)"$/, (code: string) => {
      expect(result?.error?.code).toBe(code);
    });
    and(/^真项目页面标题应仍为 "([^"]+)"$/, (title: string) => {
      const html = fs.readFileSync(projectFile("demo", "index.html"), "utf8");
      expect(html).toContain(`<title>${title}</title>`);
    });
  });

  test("A3 没有可撤销基线时拒绝应用", ({ given, when, then, and }) => {
    background(given);
    when(/^准备一个没有基线检查点的副本并只运行 review\.adapt$/, async () => {
      await api!.rpc(RPC.fs.copy, {
        from: { root: "asset", assetId: "template.GameScaffold", path: "." },
        to: { root: "project", projectId: "norevert", path: "." },
        exclude: ["node_modules", ".gamemagic"]
      });
      const baseline = fs.readFileSync(projectFile("norevert", "index.html"), "utf8");
      const proposal = proposalFor("新内容");
      const created = await api!.rpc<{ runId: string }>(RPC.work.create, {
        projectId: "norevert"
      });
      await api!.rpc(RPC.fs.write, {
        ref: { root: "work", projectId: "norevert", runId: created.runId, path: "index.html" },
        content: renderedWith(baseline, proposal)
      });
      result = await runReview("norevert", "review-adapt", "review.adapt", {
        proposal,
        runId: created.runId
      });
    });
    then(/^结果应失败$/, () => expect(result?.ok).toBe(false));
    and(/^failedStep 应为 "([^"]+)"$/, (stepId: string) => {
      expect(result?.failedStep).toBe(stepId);
    });
    and(/^错误码应为 "([^"]+)"$/, (code: string) => {
      expect(result?.error?.code).toBe(code);
    });
  });

  test("A4 测试被弱化时拒绝应用", ({ given, when, then, and }) => {
    background(given);
    when(/^准备一个把测试写成 expect\(true\) 的副本并只运行 review\.code$/, async () => {
      const baseline = fs.readFileSync(projectFile("demo", "index.html"), "utf8");
      const proposal = proposalFor("新内容");
      const created = await api!.rpc<{ runId: string }>(RPC.work.create, { projectId: "demo" });
      await api!.rpc(RPC.fs.write, {
        ref: { root: "work", projectId: "demo", runId: created.runId, path: "index.html" },
        content: renderedWith(baseline, proposal)
      });
      await api!.rpc(RPC.fs.write, {
        ref: {
          root: "work",
          projectId: "demo",
          runId: created.runId,
          path: "test/game.steps.ts"
        },
        content: 'it("adds text", () => { expect(' + 'true)' + '.toBe(true); });\n'
      });
      const diff = await api!.rpc<WorkDiffResult>(RPC.work.diff, {
        projectId: "demo",
        runId: created.runId
      });
      result = await runReview("demo", "review-code", "review.code", {
        proposal,
        runId: created.runId,
        diff
      });
    });
    then(/^结果应失败$/, () => expect(result?.ok).toBe(false));
    and(/^failedStep 应为 "([^"]+)"$/, (stepId: string) => {
      expect(result?.failedStep).toBe(stepId);
    });
    and(/^错误码应为 "([^"]+)"$/, (code: string) => {
      expect(result?.error?.code).toBe(code);
    });
  });

  test("A4 注释写了目标文本但断言恒真时拒绝应用", ({ given, when, then, and }) => {
    background(given);
    when(
      /^准备一个注释写了目标文本但断言为 expect\(1\)\.toBe\(1\) 的副本并只运行 review\.code$/,
      async () => {
        const baseline = fs.readFileSync(projectFile("demo", "index.html"), "utf8");
        const proposal = proposalFor("新内容");
        const created = await api!.rpc<{ runId: string }>(RPC.work.create, { projectId: "demo" });
        await api!.rpc(RPC.fs.write, {
          ref: { root: "work", projectId: "demo", runId: created.runId, path: "index.html" },
          content: renderedWith(baseline, proposal)
        });
        await api!.rpc(RPC.fs.write, {
          ref: {
            root: "work",
            projectId: "demo",
            runId: created.runId,
            path: "test/game.steps.ts"
          },
          content:
            '// 验证新内容\nit("adds text", () => { expect(1).toBe(1); });\n'
        });
        const diff = await api!.rpc<WorkDiffResult>(RPC.work.diff, {
          projectId: "demo",
          runId: created.runId
        });
        result = await runReview("demo", "review-code", "review.code", {
          proposal,
          runId: created.runId,
          diff
        });
      }
    );
    then(/^结果应失败$/, () => expect(result?.ok).toBe(false));
    and(/^failedStep 应为 "([^"]+)"$/, (stepId: string) => {
      expect(result?.failedStep).toBe(stepId);
    });
    and(/^错误码应为 "([^"]+)"$/, (code: string) => {
      expect(result?.error?.code).toBe(code);
    });
  });

  test("A4 append 提案缺少目标文本时无法验证", ({ given, when, then, and }) => {
    background(given);
    when(/^准备一个缺少目标文本的 append 提案副本并只运行 review\.code$/, async () => {
      const baseline = fs.readFileSync(projectFile("demo", "index.html"), "utf8");
      const proposal = proposalFor("新内容");
      const created = await api!.rpc<{ runId: string }>(RPC.work.create, { projectId: "demo" });
      await api!.rpc(RPC.fs.write, {
        ref: { root: "work", projectId: "demo", runId: created.runId, path: "index.html" },
        content: renderedWith(baseline, proposal)
      });
      const diff = await api!.rpc<WorkDiffResult>(RPC.work.diff, {
        projectId: "demo",
        runId: created.runId
      });
      result = await runReview("demo", "review-code", "review.code", {
        proposal: { ...proposal, params: {} },
        runId: created.runId,
        diff
      });
    });
    then(/^结果应失败$/, () => expect(result?.ok).toBe(false));
    and(/^failedStep 应为 "([^"]+)"$/, (stepId: string) => {
      expect(result?.failedStep).toBe(stepId);
    });
    and(/^错误码应为 "([^"]+)"$/, (code: string) => {
      expect(result?.error?.code).toBe(code);
    });
  });

  test("A4 append 测试没有覆盖目标选择器时拒绝应用", ({ given, when, then, and }) => {
    background(given);
    when(/^准备一个只断言目标文字未涉及目标选择器的副本并只运行 review\.code$/, async () => {
      const baseline = fs.readFileSync(projectFile("demo", "index.html"), "utf8");
      const proposal = proposalFor("新内容");
      const created = await api!.rpc<{ runId: string }>(RPC.work.create, { projectId: "demo" });
      await api!.rpc(RPC.fs.write, {
        ref: { root: "work", projectId: "demo", runId: created.runId, path: "index.html" },
        content: renderedWith(baseline, proposal)
      });
      await api!.rpc(RPC.fs.write, {
        ref: {
          root: "work",
          projectId: "demo",
          runId: created.runId,
          path: "test/game.steps.ts"
        },
        content: 'it("adds text", () => { expect(page).toContain("新内容"); });\n'
      });
      const diff = await api!.rpc<WorkDiffResult>(RPC.work.diff, {
        projectId: "demo",
        runId: created.runId
      });
      result = await runReview("demo", "review-code", "review.code", {
        proposal,
        runId: created.runId,
        diff
      });
    });
    then(/^结果应失败$/, () => expect(result?.ok).toBe(false));
    and(/^failedStep 应为 "([^"]+)"$/, (stepId: string) => {
      expect(result?.failedStep).toBe(stepId);
    });
    and(/^错误码应为 "([^"]+)"$/, (code: string) => {
      expect(result?.error?.code).toBe(code);
    });
  });

  test("A4 行为改动没有对应测试时拒绝应用", ({ given, when, then, and }) => {
    background(given);
    when(/^准备一个已有测试但本次未改测试的副本并只运行 review\.code$/, async () => {
      await api!.rpc(RPC.fs.write, {
        ref: { root: "project", projectId: "demo", path: "test/game.steps.ts" },
        content: 'it("adds text", () => { expect(page).toContain("新内容"); });\n'
      });
      const baseline = fs.readFileSync(projectFile("demo", "index.html"), "utf8");
      const proposal = proposalFor("新内容");
      const created = await api!.rpc<{ runId: string }>(RPC.work.create, { projectId: "demo" });
      await api!.rpc(RPC.fs.write, {
        ref: { root: "work", projectId: "demo", runId: created.runId, path: "index.html" },
        content: renderedWith(baseline, proposal)
      });
      const diff = await api!.rpc<WorkDiffResult>(RPC.work.diff, {
        projectId: "demo",
        runId: created.runId
      });
      result = await runReview("demo", "review-code", "review.code", {
        proposal,
        runId: created.runId,
        diff
      });
    });
    then(/^结果应失败$/, () => expect(result?.ok).toBe(false));
    and(/^failedStep 应为 "([^"]+)"$/, (stepId: string) => {
      expect(result?.failedStep).toBe(stepId);
    });
    and(/^错误码应为 "([^"]+)"$/, (code: string) => {
      expect(result?.error?.code).toBe(code);
    });
  });
});
