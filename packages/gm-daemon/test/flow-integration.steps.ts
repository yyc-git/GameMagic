import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { run as newGameRun } from "../../../platform-modules/flow-new-game/src/index";
import {
  apply as aiEditApply,
  applyProposal as aiEditApplyProposal,
  run as aiEditRun
} from "../../../platform-modules/flow-ai-edit/src/index";
import { run as runGameRun } from "../../../platform-modules/flow-run-game/src/index";
import { HARD_DEADLINE_GRACE_MS, spawnHermes } from "../src/hermes";
import { makeContext, startTestDaemon, type TestDaemon } from "./helpers";

const feature = loadFeature(path.join(__dirname, "..", "..", "..", "specs", "flow-integration.feature"));

let api: TestDaemon | null = null;
const savedHermesEntry = process.env.GM_HERMES_ENTRY;

afterEach(async () => {
  if (savedHermesEntry === undefined) {
    delete process.env.GM_HERMES_ENTRY;
  } else {
    process.env.GM_HERMES_ENTRY = savedHermesEntry;
  }
  if (api) {
    await api.close();
    api = null;
  }
});

function workRoot(): string {
  return path.join(api!.projectsDir, "integration-project", ".gamemagic", "work");
}

defineFeature(feature, (test) => {
  test("从新建项目到加文字再到运行，全程走真实链路", ({ given, when, then, and }) => {
    let proposal: any = null;
    let runId = "";
    let applied: any = null;
    let runUrl = "";

    given(
      /^新建一个项目，项目名为 "([^"]+)"，项目描述为 "([^"]+)"$/,
      async (name: string, requirement: string) => {
        api = await startTestDaemon();
        await newGameRun(makeContext(api, { id: "integration-project", name, requirement }));
      }
    );

    and(/^项目的 index\.html 已生成，含 gm-title 与 gm-desc-src$/, () => {
      const html = fs.readFileSync(path.join(api!.projectsDir, "integration-project", "index.html"), "utf8");
      expect(html).toContain('class="gm-title"');
      expect(html).toContain('class="gm-desc-src"');
    });

    when(/^用户输入需求 "([^"]+)"$/, async (prompt: string) => {
      const result = await aiEditRun(
        makeContext(api!, { id: "integration-project", name: "集成测试项目", requirement: "验证端到端流程" }),
        prompt
      );
      expect(result.ok).toBe(true);
      proposal = result.proposal;
    });

    then(/^平台匹配到能力 ([\w-]+)$/, (capabilityId: string) => {
      expect(proposal?.capabilityId).toBe(capabilityId);
    });

    and(/^提案包含目标文件 index\.html 与 patch 预览$/, () => {
      expect(proposal?.target?.file).toBe("index.html");
      expect(typeof proposal?.preview).toBe("string");
      expect(proposal?.preview).toContain("data-gm-ai=\"added\"");
    });

    when(/^用户确认执行$/, async () => {
      const generated = await aiEditApplyProposal(
        makeContext(api!, { id: "integration-project", name: "集成测试项目", requirement: "验证端到端流程" }),
        proposal
      );
      expect(generated.ok).toBe(true);
      runId = generated.runId as string;
    });

    then(/^副本被创建一次（不重复创建，无 E_CONFLICT）$/, () => {
      const runs = fs.existsSync(workRoot())
        ? fs.readdirSync(workRoot()).filter((name) => !name.startsWith("."))
        : [];
      expect(runs).toEqual([runId]);
    });

    and(/^门禁七道全部通过$/, async () => {
      applied = await aiEditApply(
        makeContext(api!, { id: "integration-project", name: "集成测试项目", requirement: "验证端到端流程" }),
        runId
      );
      expect(applied.ok).toBe(true);
      expect(applied.blockedAt ?? null).toBeNull();
      expect(applied.checks.map((check: { id: number }) => check.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(applied.checks.every((check: { ok: boolean }) => check.ok)).toBe(true);
    });

    when(/^用户点击应用$/, () => {
      expect(applied.ok).toBe(true);
    });

    then(/^项目根目录的 index\.html 含 data-gm-ai="added" 的 div$/, () => {
      const html = fs.readFileSync(path.join(api!.projectsDir, "integration-project", "index.html"), "utf8");
      expect(html).toContain('data-gm-ai="added"');
      expect(html).toMatch(/<div[^>]*data-gm-ai="added"[^>]*>/);
    });

    and(/^内容为 "([^"]+)"$/, (text: string) => {
      const html = fs.readFileSync(path.join(api!.projectsDir, "integration-project", "index.html"), "utf8");
      expect(html).toContain(text);
    });

    when(/^用户点击运行$/, async () => {
      const result = await runGameRun(
        makeContext(api!, { id: "integration-project", name: "集成测试项目", requirement: "验证端到端流程" })
      );
      runUrl = result.url;
    });

    then(/^运行服务返回 200$/, async () => {
      const res = await fetch(runUrl);
      expect(res.status).toBe(200);
    });

    and(/^页面正文含 "([^"]+)"$/, async (text: string) => {
      const res = await fetch(runUrl);
      const body = await res.text();
      expect(body).toContain(text);
    });
  });

  test("不匹配的需求被明确拒绝，不产生任何副本", ({ given, when, then, and }) => {
    let result: any = null;
    let hermesMarker = "";
    let workExistsBefore = false;

    given(/^已有一个项目$/, async () => {
      api = await startTestDaemon();
      await newGameRun(
        makeContext(api, { id: "integration-project", name: "集成测试项目", requirement: "验证端到端流程" })
      );
      const markerDir = fs.mkdtempSync(path.join(os.tmpdir(), "gm-hermes-marker-"));
      hermesMarker = path.join(markerDir, "called.marker");
      const script = path.join(markerDir, "hermes.cjs");
      fs.writeFileSync(script, `require("node:fs").writeFileSync(${JSON.stringify(hermesMarker)}, "called");\n`, "utf8");
      process.env.GM_HERMES_ENTRY = script;
      workExistsBefore = fs.existsSync(workRoot());
    });

    when(/^用户输入需求 "([^"]+)"$/, async (prompt: string) => {
      result = await aiEditRun(
        makeContext(api!, { id: "integration-project", name: "集成测试项目", requirement: "验证端到端流程" }),
        prompt
      );
    });

    then(/^返回 (E_[A-Z_]+)$/, (code: string) => {
      expect(result.ok).toBe(false);
      expect(result.classification).toBe(code);
    });

    and(/^该错误信息包含当前支持的能力清单$/, () => {
      expect(result.error).toContain("当前只支持");
    });

    and(/^未创建任何副本$/, () => {
      expect(workExistsBefore).toBe(false);
      expect(fs.existsSync(workRoot())).toBe(false);
    });

    and(/^hermes 未被调用$/, () => {
      expect(fs.existsSync(hermesMarker)).toBe(false);
    });
  });

  test("hermes 调用永不退出时仍在硬 deadline 内返回", ({ given, when, then }) => {
    const softTimeoutMs = 500;
    let started = 0;
    let elapsed = 0;
    let outcome: Awaited<ReturnType<typeof spawnHermes>> | null = null;

    given(/^hermes 命令被替换为永不退出的进程$/, () => {
      expect(process.execPath).toBeTruthy();
    });

    when(/^平台调用 hermes\.run$/, async () => {
      started = Date.now();
      outcome = await spawnHermes(
        { cmd: process.execPath, args: ["-e", "setInterval(() => {}, 1000)"] },
        os.tmpdir(),
        softTimeoutMs
      );
      elapsed = Date.now() - started;
    });

    then(/^在 timeoutMs \+ 8s 内返回（不挂死）$/, () => {
      expect(outcome?.timedOut).toBe(true);
      expect(elapsed).toBeLessThan(softTimeoutMs + HARD_DEADLINE_GRACE_MS + 8000);
    });
  });
});
