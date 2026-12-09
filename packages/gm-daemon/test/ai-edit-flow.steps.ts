import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { normalizeTrace, RPC, type CageCheck, type RawMessage } from "gm-protocol";
import { run as newGameRun } from "../../../platform-modules/flow-new-game/src/index";
import { run as runGameRun } from "../../../platform-modules/flow-run-game/src/index";
import { apply as aiEditApply, applyProposal as aiEditApplyProposal, run as aiEditRun } from "../../../platform-modules/flow-ai-edit/src/index";
import { workApply } from "../src/work";
import { createHermesStub, clearHermesEnv, type HermesStub } from "./hermes-stub";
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
    "ai-edit-flow.feature"
  )
);

let api: TestDaemon;
let stub: HermesStub | null = null;

function projectDir(): string {
  return path.join(api.projectsDir, "demo");
}
function workDir(runId: string): string {
  return path.join(projectDir(), ".gamemagic", "work", runId);
}
function hash(file: string): string {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}
function allGreen(): CageCheck[] {
  return ([1, 2, 3, 4, 5, 6, 7] as const).map((id) => ({
    id,
    name: String(id),
    ok: true,
    detail: "ok"
  }));
}

function msg(partial: Partial<RawMessage>): RawMessage {
  return {
    id: partial.id ?? "m",
    role: partial.role ?? "assistant",
    content: partial.content ?? null,
    reasoning: partial.reasoning ?? null,
    reasoningContent: partial.reasoningContent ?? null,
    reasoningDetails: partial.reasoningDetails ?? null,
    toolCalls: partial.toolCalls ?? null,
    toolName: partial.toolName ?? null,
    displayKind: partial.displayKind ?? null,
    ts: partial.ts ?? new Date().toISOString()
  };
}

afterEach(async () => {
  if (stub) {
    stub.cleanup();
    stub = null;
  }
  clearHermesEnv();
  if (api) {
    await api.close();
  }
});

function background(given: any): void {
  given(/^daemon 已在临时端口启动$/, async () => {
    api = await startTestDaemon();
  });
  given(/^项目 "([^"]+)" 已存在且可运行$/, async (id: string) => {
    await newGameRun(makeContext(api, { id, name: id, requirement: "做一个方块跳跃游戏" }));
  });
  given(/^GM_HERMES_ENTRY 指向可执行的 hermes$/, () => {
    stub = createHermesStub(process.env.GM_HERMES_LIVE === "1" ? "full" : "full");
    if (process.env.GM_HERMES_LIVE === "1") {
      clearHermesEnv();
    }
  });
}

defineFeature(feature, (test) => {
  test("创建副本时排除元数据目录", ({ given, when, then, and }) => {
    background(given);
    let runId = "";
    let baseDir = "";

    given(/^项目 "([^"]+)" 含 \.gamemagic 与 node_modules$/, (id: string) => {
      fs.mkdirSync(path.join(api.projectsDir, id, "node_modules"), { recursive: true });
      fs.mkdirSync(path.join(api.projectsDir, id, "dist"), { recursive: true });
      fs.writeFileSync(path.join(api.projectsDir, id, "node_modules", "x.js"), "x", "utf8");
    });
    when(/^调用 work\.create \{projectId:"([^"]+)"\}$/, async (id: string) => {
      const result = await api.rpc<{ runId: string; baseDir: string }>(RPC.work.create, {
        projectId: id
      });
      runId = result.runId;
      baseDir = result.baseDir;
    });
    then(/^应返回唯一 runId$/, () => {
      expect(runId.length).toBeGreaterThan(0);
    });
    and(/^副本目录应为 "([^"]+)"$/, () => {
      expect(path.resolve(baseDir)).toBe(path.resolve(workDir(runId)));
    });
    and(/^副本内不应包含 \.gamemagic、node_modules、dist$/, () => {
      expect(fs.existsSync(path.join(baseDir, ".gamemagic"))).toBe(false);
      expect(fs.existsSync(path.join(baseDir, "node_modules"))).toBe(false);
      expect(fs.existsSync(path.join(baseDir, "dist"))).toBe(false);
    });
  });

  test("hermes 真跑并按 cwd 定位会话", ({ given, when, then, and }) => {
    background(given);
    let prompt = "";
    let result: any = null;

    given(/^提交提示词 "([^"]+)"$/, (value: string) => {
      prompt = value;
    });
    when(/^调用 hermes\.run \{projectId:"([^"]+)",prompt:"\.\.\."\}$/, async (id: string) => {
      const live = process.env.GM_HERMES_LIVE === "1";
      result = await api.rpc<any>(RPC.hermes.run, {
        projectId: id,
        prompt,
        timeoutMs: live ? 180000 : 20000
      });
    });
    then(/^state\.db 的 sessions 应新增一行且 cwd 等于副本绝对路径$/, async () => {
      expect(result.classification).not.toBe("no_session");
      const sessions = await api.rpc<any[]>(RPC.hermes.sessions, { cwd: workDir(result.runId) });
      expect(sessions.length).toBeGreaterThanOrEqual(1);
      expect(path.resolve(sessions[0].cwd).toLowerCase()).toBe(
        path.resolve(workDir(result.runId)).toLowerCase()
      );
    });
    and(/^messages 中至少一条 reasoning 或 reasoning_content 非空$/, () => {
      const hasReasoning = (result.messages as RawMessage[]).some(
        (item) => (item.reasoning ?? "").trim() || (item.reasoningContent ?? "").trim()
      );
      expect(hasReasoning).toBe(true);
    });
    and(/^返回的 sessionId 应与该 sessions 行一致$/, async () => {
      const sessions = await api.rpc<any[]>(RPC.hermes.sessions, { cwd: workDir(result.runId) });
      expect(sessions[0].id).toBe(result.sessionId);
    });
  });

  test("思考归一化为五个阶段", ({ given, when, then, and }) => {
    background(given);
    let messages: RawMessage[] = [];
    let trace: ReturnType<typeof normalizeTrace>;

    given(/^messages 依次包含：读取文件、规划、写文件、运行检查、总结$/, () => {
      messages = [
        msg({ role: "user", content: "把首页标题改成测试标题", ts: "2026-01-01T00:00:00.000Z" }),
        msg({ toolCalls: [{ name: "read" }], ts: "2026-01-01T00:00:01.000Z" }),
        msg({ reasoning: "先规划步骤，然后修改首页标题。", ts: "2026-01-01T00:00:02.000Z" }),
        msg({ toolCalls: [{ name: "write" }], ts: "2026-01-01T00:00:03.000Z" }),
        msg({ toolCalls: [{ name: "run" }], ts: "2026-01-01T00:00:04.000Z" }),
        msg({ content: "已完成", ts: "2026-01-01T00:00:05.000Z" })
      ];
    });
    when(/^调用 gm-protocol 的 normalizeTrace$/, () => {
      trace = normalizeTrace(messages);
    });
    then(/^stages 的 stage 序列应为 analyze、plan、edit、verify、done$/, () => {
      expect(trace.stages.map((segment) => segment.stage)).toEqual([
        "analyze",
        "plan",
        "edit",
        "verify",
        "done"
      ]);
    });
    and(/^每段应带有可折叠的 raw 原文块$/, () => {
      expect(trace.stages.every((segment) => segment.raw.length > 0)).toBe(true);
    });
    and(/^input 应保留用户提示词原文$/, () => {
      expect(trace.input[0].text).toContain("测试标题");
    });
  });

  test("无文件变更时给出提示", ({ given, when, then, and }) => {
    background(given);
    let runResult: any = null;
    let diff: any = null;

    given(/^hermes 运行成功但未改动副本任何文件$/, async () => {
      process.env.STUB_MODE = "full";
      runResult = await api.rpc<any>(RPC.hermes.run, {
        projectId: "demo",
        prompt: "只看看不要改",
        timeoutMs: 20000
      });
    });
    when(/^调用 work\.diff$/, async () => {
      diff = await api.rpc<any>(RPC.work.diff, { projectId: "demo", runId: runResult.runId });
    });
    then(/^files 应为空$/, () => {
      expect(diff.files).toEqual([]);
    });
    and(/^分类应为 no_changes$/, () => {
      expect(runResult.classification).toBe("no_changes");
    });
    and(/^不应进入 apply 流程$/, () => {
      expect(diff.files.length).toBe(0);
    });
  });

  test("超时中断并清理进程", ({ given, when, then, and }) => {
    background(given);
    let result: any = null;

    given(/^以 timeoutMs 1 调用 hermes\.run$/, async () => {
      process.env.STUB_MODE = "sleep";
      result = await api.rpc<any>(RPC.hermes.run, {
        projectId: "demo",
        prompt: "慢动作",
        timeoutMs: 1
      });
    });
    when(/^hermes 进程未在超时内结束$/, () => {
      expect(result.timedOut).toBe(true);
    });
    then(/^应返回 classification "([^"]+)"$/, (value: string) => {
      expect(result.classification).toBe(value);
    });
    and(/^应杀掉 hermes 进程树$/, () => {
      expect(result.timedOut).toBe(true);
      expect(result.sessionId).toBeUndefined();
    });
    and(/^应写入事件 ai\.run\.failed 且 reason 为 timeout$/, async () => {
      const events = await api.rpc<any[]>(RPC.state.eventsList, { projectId: "demo" });
      const failed = events.filter((event) => event.type === "ai.run.failed");
      expect(failed.some((event) => event.payload.reason === "timeout")).toBe(true);
    });
  });

  test("并发两次编辑不串会话", ({ given, when, then, and }) => {
    background(given);
    const stamp = Date.now();
    const runA = `A-${stamp}`;
    const runB = `B-${stamp}`;
    let resultA: any;
    let resultB: any;

    given(/^同时发起两次 hermes\.run，runId 分别为 A 与 B$/, () => {
      expect(runA).not.toBe(runB);
    });
    when(/^两次运行都结束$/, async () => {
      process.env.STUB_MODE = "full";
      [resultA, resultB] = await Promise.all([
        api.rpc<any>(RPC.hermes.run, { projectId: "demo", prompt: "A", runId: runA, timeoutMs: 20000 }),
        api.rpc<any>(RPC.hermes.run, { projectId: "demo", prompt: "B", runId: runB, timeoutMs: 20000 })
      ]);
    });
    then(/^A 的会话 cwd 应等于 A 的副本目录$/, async () => {
      const rows = await api.rpc<any[]>(RPC.hermes.sessions, { cwd: workDir(runA) });
      expect(rows.length).toBeGreaterThanOrEqual(1);
    });
    and(/^B 的会话 cwd 应等于 B 的副本目录$/, async () => {
      const rows = await api.rpc<any[]>(RPC.hermes.sessions, { cwd: workDir(runB) });
      expect(rows.length).toBeGreaterThanOrEqual(1);
    });
    and(/^两次返回的 sessionId 不应相同$/, () => {
      expect(resultA.sessionId).not.toBe(resultB.sessionId);
    });
  });

  test("找不到会话时分类失败", ({ given, when, then, and }) => {
    background(given);
    let result: any = null;

    given(/^hermes 退出码为 0 但 sessions 中无匹配 cwd 的记录$/, () => {
      process.env.STUB_MODE = "no_session";
    });
    when(/^调用 hermes\.run$/, async () => {
      result = await api.rpc<any>(RPC.hermes.run, {
        projectId: "demo",
        prompt: "找不到会话",
        timeoutMs: 20000
      });
    });
    then(/^应返回分类 "([^"]+)"$/, (value: string) => {
      expect(result.classification).toBe(value);
    });
    and(/^应写入事件 ai\.run\.failed$/, async () => {
      const events = await api.rpc<any[]>(RPC.state.eventsList, { projectId: "demo" });
      expect(events.some((event) => event.type === "ai.run.failed")).toBe(true);
    });
  });

  test("apply 路径越界被拒绝", ({ given, when, then, and }) => {
    background(given);
    let runId = "";
    let response: any;

    given(/^副本中存在映射到 "\.\.\/\.\.\/evil\.txt" 的变更$/, async () => {
      const created = await api.rpc<{ runId: string }>(RPC.work.create, { projectId: "demo" });
      runId = created.runId;
    });
    when(/^调用 work\.apply 应用该路径$/, () => {
      // Direct public work.apply is gone; the internal applier still rejects
      // traversal, and the cage is the only path that can reach it in prod.
      let code = "";
      try {
        workApply({
          projectId: "demo",
          runId,
          paths: ["../../evil.txt"],
          checks: allGreen()
        });
      } catch (err) {
        code = (err as { code?: string }).code ?? "";
      }
      response = { json: { ok: false, error: { code } } };
    });
    then(/^应返回 (E_[A-Z_]+)$/, (code: string) => {
      expect(response.json.ok).toBe(false);
      expect(response.json.error.code).toBe(code);
    });
    and(/^真项目之外不应出现 evil\.txt$/, () => {
      expect(fs.existsSync(path.join(api.projectsDir, "evil.txt"))).toBe(false);
      expect(fs.existsSync(path.join(api.root, "evil.txt"))).toBe(false);
    });
  });

  test("apply 中途失败回滚", ({ given, when, then, and }) => {
    background(given);
    let runId = "";
    let before: Record<string, string> = {};
    let response: any;

    given(/^work\.diff 已生成 3 个文件的变更$/, async () => {
      for (const name of ["000.txt", "zzz.txt"]) {
        await api.rpc(RPC.fs.write, {
          ref: { root: "project", projectId: "demo", path: name },
          content: `orig-${name}`
        });
      }
      const created = await api.rpc<{ runId: string }>(RPC.work.create, { projectId: "demo" });
      runId = created.runId;
      await api.rpc(RPC.fs.write, {
        ref: { root: "work", projectId: "demo", runId, path: "000.txt" },
        content: "new-000"
      });
      await api.rpc(RPC.fs.write, {
        ref: { root: "work", projectId: "demo", runId, path: "zzz.txt" },
        content: "new-zzz"
      });
      await api.rpc(RPC.fs.write, {
        ref: { root: "work", projectId: "demo", runId, path: "aaa.txt" },
        content: "new-aaa"
      });
      // Force the second file (aaa.txt, added in work) to fail on apply:
      // the project has a directory at that path, and rmSync(dir) throws.
      fs.mkdirSync(path.join(projectDir(), "aaa.txt"));
      before.aaa = hash(path.join(projectDir(), "000.txt"));
      before.zzz = hash(path.join(projectDir(), "zzz.txt"));
    });
    and(/^应用第 2 个文件时强制失败$/, () => {
      expect(fs.statSync(path.join(projectDir(), "aaa.txt")).isDirectory()).toBe(true);
    });
    when(/^调用 work\.apply$/, () => {
      let code = "";
      try {
        workApply({ projectId: "demo", runId, checks: allGreen() });
      } catch (err) {
        code = (err as { code?: string }).code ?? "";
      }
      response = { json: { ok: code === "", error: code ? { code } : undefined } };
    });
    then(/^应恢复到 apply 前的快照 checkpointSeq$/, async () => {
      expect(response.json.ok).toBe(false);
      const events = await api.rpc<any[]>(RPC.state.eventsList, { projectId: "demo" });
      expect(events.some((event) => event.type === "ai.patch.failed")).toBe(true);
    });
    and(/^真项目文件哈希应回到 apply 前$/, () => {
      expect(hash(path.join(projectDir(), "000.txt"))).toBe(before.aaa);
      expect(hash(path.join(projectDir(), "zzz.txt"))).toBe(before.zzz);
    });
    and(/^应写入事件 ai\.patch\.failed$/, async () => {
      const events = await api.rpc<any[]>(RPC.state.eventsList, { projectId: "demo" });
      expect(events.some((event) => event.type === "ai.patch.failed")).toBe(true);
    });
  });

  test("应用后可运行看到效果", ({ given, when, then }) => {
    background(given);
    let runId = "";
    let applied: any;
    let pageText = "";
    let jobId = "";

    given(/^work\.diff 包含对 index\.html 的修改$/, async () => {
      const created = await api.rpc<{ runId: string }>(RPC.work.create, { projectId: "demo" });
      runId = created.runId;
      const read = await api.rpc<{ content: string }>(RPC.fs.read, {
        ref: { root: "work", projectId: "demo", runId, path: "index.html" }
      });
      const updated = read.content.replace(
        "</main>",
        '<div id="ai-result">AI-MODIFIED-TITLE</div></main>'
      );
      await api.rpc(RPC.fs.write, {
        ref: { root: "work", projectId: "demo", runId, path: "index.html" },
        content: updated
      });
    });
    when(/^调用 work\.apply 应用全部变更$/, () => {
      applied = workApply({ projectId: "demo", runId, checks: allGreen() });
    });
    then(/^应写入事件 ai\.patch\.applied 且包含 checkpointSeq$/, async () => {
      expect(typeof applied.checkpointSeq).toBe("number");
      const events = await api.rpc<any[]>(RPC.state.eventsList, { projectId: "demo" });
      expect(events.some((event) => event.type === "ai.patch.applied")).toBe(true);
    });
    when(/^调用 flow-run-game 运行项目$/, async () => {
      const result = await runGameRun(makeContext(api, { id: "demo", name: "demo" }));
      jobId = result.jobId;
      const page = await fetch(result.url);
      pageText = await page.text();
    });
    then(/^预览正文应包含 AI 修改后的文本$/, async () => {
      expect(pageText).toContain("AI-MODIFIED-TITLE");
      if (jobId) {
        await api.rpc(RPC.proc.kill, { jobId, tree: true }).catch(() => undefined);
      }
    });
  });

  test("丢弃副本", ({ given, when, then, and }) => {
    background(given);
    let runId = "";

    given(/^存在副本目录 runId "([^"]+)"$/, async (value: string) => {
      runId = value;
      await api.rpc(RPC.work.create, { projectId: "demo", runId });
    });
    when(/^调用 work\.discard \{projectId:"([^"]+)",runId:"([^"]+)"\}$/, async (id: string, value: string) => {
      await api.rpc(RPC.work.discard, { projectId: id, runId: value });
    });
    then(/^副本目录应被删除$/, () => {
      expect(fs.existsSync(workDir(runId))).toBe(false);
    });
    and(/^应写入事件 ai\.patch\.discarded$/, async () => {
      const events = await api.rpc<any[]>(RPC.state.eventsList, { projectId: "demo" });
      expect(events.some((event) => event.type === "ai.patch.discarded")).toBe(true);
    });
  });

  test("生产 apply 必须经过七道笼子", ({ given, when, then, and }) => {
    background(given);
    let runId = "";
    let result: any = null;

    given(/^work 副本已修改 index\.html$/, async () => {
      const created = await api.rpc<{ runId: string }>(RPC.work.create, { projectId: "demo" });
      runId = created.runId;
      const read = await api.rpc<{ content: string }>(RPC.fs.read, {
        ref: { root: "work", projectId: "demo", runId, path: "index.html" }
      });
      const updated = read.content.replace(
        "</main>",
        '<div id="cage-marker">CAGE-APPLIED</div></main>'
      );
      await api.rpc(RPC.fs.write, {
        ref: { root: "work", projectId: "demo", runId, path: "index.html" },
        content: updated
      });
    });

    when(/^调用 flow-ai-edit\.apply 应用$/, async () => {
      result = await aiEditApply(makeContext(api, { id: "demo", name: "demo" }), runId);
    });

    then(/^返回的 checks 应包含第 1 到第 7 道且全部通过$/, () => {
      expect(result.ok).toBe(true);
      expect(result.checks.map((check: CageCheck) => check.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(result.checks.every((check: CageCheck) => check.ok)).toBe(true);
    });

    and(/^真项目应写入 AI 修改后的文本$/, async () => {
      const html = fs.readFileSync(path.join(projectDir(), "index.html"), "utf8");
      expect(html).toContain("CAGE-APPLIED");
      const events = await api.rpc<any[]>(RPC.state.eventsList, { projectId: "demo" });
      expect(events.some((event) => event.type === "cage.passed")).toBe(true);
      const gate2 = events.find(
        (event) => event.type === "cage.check" && event.payload.id === 2
      );
      expect(gate2).toBeTruthy();
      expect(gate2?.payload.ok).toBe(true);
    });
  });

  // N1 positive: a real deletion is a first-class patch entry and runs through
  // all seven gates before it is written to the real project.
  test("删除路径正常走完七道", ({ given, when, then, and }) => {
    background(given);
    let runId = "";
    let result: any = null;

    given(/^work 副本删除了 "([^"]+)"$/, async (file: string) => {
      const created = await api.rpc<{ runId: string }>(RPC.work.create, { projectId: "demo" });
      runId = created.runId;
      const target = path.join(workDir(runId), file);
      expect(fs.existsSync(target)).toBe(true);
      fs.rmSync(target, { force: true });
    });

    when(/^调用 flow-ai-edit\.apply 应用$/, async () => {
      result = await aiEditApply(makeContext(api, { id: "demo", name: "demo" }), runId);
    });

    then(/^返回的 checks 应包含第 1 到第 7 道且全部通过$/, () => {
      expect(result.ok).toBe(true);
      expect(result.checks.map((check: CageCheck) => check.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(result.checks.every((check: CageCheck) => check.ok)).toBe(true);
    });

    and(/^真项目应删除该文件$/, () => {
      expect(fs.existsSync(path.join(projectDir(), "README.md"))).toBe(false);
    });
  });

  // #2 mutation lock: the production apply path declares `paths` as scope while
  // the patch still carries every work-copy change. If gate #2 is neutered to
  // "always ok", evil.txt lands in the real project and this test goes red.
  test("生产 apply 越界被第 2 道拦下", ({ given, when, then, and }) => {
    background(given);
    let runId = "";
    let result: any = null;

    given(/^work 副本同时修改了 index\.html 与 evil\.txt$/, async () => {
      const created = await api.rpc<{ runId: string }>(RPC.work.create, { projectId: "demo" });
      runId = created.runId;
      const read = await api.rpc<{ content: string }>(RPC.fs.read, {
        ref: { root: "work", projectId: "demo", runId, path: "index.html" }
      });
      await api.rpc(RPC.fs.write, {
        ref: { root: "work", projectId: "demo", runId, path: "index.html" },
        content: read.content.replace("</main>", '<div id="scoped">ok</div></main>')
      });
      await api.rpc(RPC.fs.write, {
        ref: { root: "work", projectId: "demo", runId, path: "evil.txt" },
        content: "should never be applied"
      });
    });

    when(/^调用 flow-ai-edit\.apply 只应用 "([^"]+)"$/, async (only: string) => {
      result = await aiEditApply(makeContext(api, { id: "demo", name: "demo" }), runId, [only]);
    });

    then(/^结果应被第 2 道拦下$/, () => {
      expect(result.ok).toBe(false);
      expect(result.blockedAt).toBe(2);
      const gate2 = result.checks.find((check: CageCheck) => check.id === 2);
      expect(gate2).toBeTruthy();
      expect(gate2?.ok).toBe(false);
      expect(gate2?.detail).toContain("scope 外");
    });

    and(/^真项目不应出现 evil\.txt$/, () => {
      expect(fs.existsSync(path.join(projectDir(), "evil.txt"))).toBe(false);
    });
  });

  // 实现补充（能力 5）：work.apply 是内部写入口，直接调用必须携带七道全绿，
  // 否则返回 E_CAGE_REQUIRED，且真项目不变。
  test("直接调用 work.apply 必须带七道全绿", ({ given, when, then, and }) => {
    background(given);
    let runId = "";
    let before = "";
    let code = "";

    given(/^存在一个未经过七道笼子的副本$/, async () => {
      const created = await api.rpc<{ runId: string }>(RPC.work.create, { projectId: "demo" });
      runId = created.runId;
      before = hash(path.join(projectDir(), "index.html"));
    });

    when(/^直接调用 work\.apply 且 checks 为空$/, () => {
      try {
        workApply({ projectId: "demo", runId, checks: [] });
      } catch (err) {
        code = (err as { code?: string }).code ?? "";
      }
    });

    then(/^应返回 (E_[A-Z_]+)$/, (expected: string) => {
      expect(code).toBe(expected);
    });

    and(/^真项目文件不应发生变化$/, () => {
      expect(hash(path.join(projectDir(), "index.html"))).toBe(before);
    });
  });

  // 实现补充（bug 修复 2026-12-09）：一次 AI 改进里 flow 与 hermes 曾双建副本，
  // 导致 hermes.run 必然报 E_CONFLICT「副本已存在」。这两条锁死该行为。
  test("一次 AI 改进不重复创建副本", ({ given, when, then, and }) => {
    background(given);
    let thrown = "";
    let runId = "";

    given(/^项目 "([^"]+)" 已存在且 hermes stub 可用$/, async (id: string) => {
      await newGameRun(makeContext(api, { id, name: id, requirement: "做一个方块跳跃游戏" }));
      stub = createHermesStub("full");
    });

    when(/^调用 flow-ai-edit 的 run 一次$/, async () => {
      try {
        const ctx = makeContext(api, { id: "demo", name: "demo", requirement: "做一个方块跳跃游戏" });
        const matched = await aiEditRun(ctx, '在页面加一句"测试标题"');
        if (!matched.ok || !matched.proposal) {
          throw new Error(matched.error ?? "未匹配到能力");
        }
        const result = await aiEditApplyProposal(ctx, matched.proposal);
        runId = result.runId ?? "";
      } catch (err) {
        thrown = err instanceof Error ? err.message : String(err);
      }
    });

    then(/^不应报"副本已存在"$/, () => {
      expect(thrown).not.toContain("副本已存在");
    });

    and(/^应返回本次的 runId$/, () => {
      expect(thrown).toBe("");
      expect(runId.length).toBeGreaterThan(0);
    });
  });

  test("连续两次 AI 改进各自独立建副本", ({ given, when, then, and }) => {
    background(given);
    const throwns: string[] = [];
    const runIds: string[] = [];

    given(/^项目 "([^"]+)" 已存在且 hermes stub 可用$/, async (id: string) => {
      await newGameRun(makeContext(api, { id, name: id, requirement: "做一个方块跳跃游戏" }));
      stub = createHermesStub("full");
    });

    when(/^连续调用 flow-ai-edit 的 run 两次$/, async () => {
      const texts = ["第一次改进", "第二次改进"];
      for (const value of texts) {
        try {
          const ctx = makeContext(api, { id: "demo", name: "demo", requirement: "做一个方块跳跃游戏" });
          const matched = await aiEditRun(ctx, `在页面加一句"${value}"`);
          if (!matched.ok || !matched.proposal) {
            throw new Error(matched.error ?? "未匹配到能力");
          }
          const result = await aiEditApplyProposal(ctx, matched.proposal);
          runIds.push(result.runId ?? "");
          throwns.push("");
        } catch (err) {
          throwns.push(err instanceof Error ? err.message : String(err));
        }
      }
    });

    then(/^两次都不应报"副本已存在"$/, () => {
      for (const t of throwns) {
        expect(t).not.toContain("副本已存在");
      }
    });

    and(/^两次返回的 runId 应不同$/, () => {
      expect(runIds.length).toBe(2);
      expect(runIds[0]).not.toBe(runIds[1]);
    });
  });

  // 实现补充（bug 修复 2026-12-09）：失败时自动清理副本，不留垃圾。
  test("hermes 运行失败时自动清理本次副本", ({ given, when, then }) => {
    background(given);
    let runId = "";
    let failed = false;

    given(/^项目 "([^"]+)" 已存在且 hermes stub 处于失败模式$/, async (id: string) => {
      await newGameRun(makeContext(api, { id, name: id, requirement: "做一个方块跳跃游戏" }));
      stub = createHermesStub("no_session");
    });

    when(/^调用 flow-ai-edit 的 run 且 hermes 判断为失败$/, async () => {
      const result = await api.rpc<any>(RPC.hermes.run, {
        projectId: "demo",
        prompt: "改一下标题",
        timeoutMs: 20000
      });
      runId = result.runId;
      failed = Boolean(result.classification);
    });

    then(/^本次 runId 对应的副本目录不应残留$/, () => {
      expect(failed).toBe(true);
      expect(runId.length).toBeGreaterThan(0);
      expect(fs.existsSync(workDir(runId))).toBe(false);
    });
  });
});
