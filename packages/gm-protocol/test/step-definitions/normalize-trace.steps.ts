import * as fs from "node:fs";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { normalizeTrace, type AiTrace, type RawMessage } from "../../src";

const feature = loadFeature(path.join(__dirname, "..", "features", "normalize-trace.feature"));

let counter = 0;

function msg(partial: Partial<RawMessage>): RawMessage {
  counter += 1;
  return {
    id: partial.id ?? `m${counter}`,
    role: partial.role ?? "assistant",
    content: partial.content ?? null,
    reasoning: partial.reasoning ?? null,
    reasoningContent: partial.reasoningContent ?? null,
    reasoningDetails: partial.reasoningDetails ?? null,
    toolCalls: partial.toolCalls ?? null,
    toolName: partial.toolName ?? null,
    displayKind: partial.displayKind ?? null,
    ts: partial.ts ?? new Date(1700000000000 + counter).toISOString()
  };
}

function tool(name: string): unknown {
  return [{ name, arguments: "{}" }];
}

let trace: AiTrace | null = null;

defineFeature(feature, (test) => {
  test("完整运行映射为 analyze→plan→edit→verify→done", ({ given, when, then, and }) => {
    let messages: RawMessage[] = [];

    given(/^一组包含用户提示、读取、规划、写入、运行与总结的消息$/, () => {
      messages = [
        msg({ role: "user", content: "把首页标题改成测试标题" }),
        msg({ toolCalls: tool("read") }),
        msg({ reasoning: "先规划步骤，然后修改首页标题。" }),
        msg({ toolCalls: tool("write") }),
        msg({ toolCalls: tool("run") }),
        msg({ content: "已完成：首页标题已更新为测试标题。" })
      ];
    });

    when(/^调用 normalizeTrace$/, () => {
      trace = normalizeTrace(messages);
    });

    then(/^阶段序列应为 analyze、plan、edit、verify、done$/, () => {
      expect(trace!.stages.map((s) => s.stage)).toEqual([
        "analyze",
        "plan",
        "edit",
        "verify",
        "done"
      ]);
    });

    and(/^input 应有 (\d+) 条且包含 "([^"]+)"$/, (count: string, text: string) => {
      expect(trace!.input).toHaveLength(Number(count));
      expect(trace!.input[0].kind).toBe("content");
      expect(trace!.input[0].text).toContain(text);
    });
  });

  test("用户提示保留在 input 且不进入阶段", ({ given, when, then, and }) => {
    let messages: RawMessage[] = [];

    given(/^只有一条用户消息 "([^"]+)"$/, (content: string) => {
      messages = [msg({ role: "user", content })];
    });

    when(/^调用 normalizeTrace$/, () => {
      trace = normalizeTrace(messages);
    });

    then(/^阶段应为空$/, () => {
      expect(trace!.stages).toEqual([]);
    });

    and(/^input 应有 (\d+) 条且 role 为 user$/, (count: string) => {
      expect(trace!.input).toHaveLength(Number(count));
      expect(trace!.input[0].role).toBe("user");
    });
  });

  test("观察类工具映射为 analyze 且高置信", ({ given, when, then, and }) => {
    let messages: RawMessage[] = [];

    given(/^一条使用 grep 工具的消息$/, () => {
      messages = [msg({ toolCalls: tool("grep") })];
    });

    when(/^调用 normalizeTrace$/, () => {
      trace = normalizeTrace(messages);
    });

    then(/^阶段应为 (\d+) 段且 stage 为 analyze$/, (count: string) => {
      expect(trace!.stages).toHaveLength(Number(count));
      expect(trace!.stages[0].stage).toBe("analyze");
    });

    and(/^置信度应为 high$/, () => {
      expect(trace!.stages[0].confidence).toBe("high");
    });
  });

  test("未知工具回退为 analyze 且低置信并保留原文", ({ given, when, then, and }) => {
    let messages: RawMessage[] = [];

    given(/^一条使用 teleport 工具的消息$/, () => {
      messages = [msg({ toolCalls: tool("teleport") })];
    });

    when(/^调用 normalizeTrace$/, () => {
      trace = normalizeTrace(messages);
    });

    then(/^stage 应为 analyze$/, () => {
      expect(trace!.stages[0].stage).toBe("analyze");
    });

    and(/^置信度应为 low$/, () => {
      expect(trace!.stages[0].confidence).toBe("low");
    });

    and(/^raw 应非空$/, () => {
      expect(trace!.stages[0].raw.length).toBeGreaterThan(0);
    });
  });

  test("编辑后的推理映射为 verify", ({ given, when, then }) => {
    let messages: RawMessage[] = [];

    given(/^先写入再推理的消息序列$/, () => {
      messages = [msg({ toolCalls: tool("write") }), msg({ reasoning: "再检查一下改动是否正确。" })];
    });

    when(/^调用 normalizeTrace$/, () => {
      trace = normalizeTrace(messages);
    });

    then(/^阶段序列应为 edit、verify$/, () => {
      expect(trace!.stages.map((s) => s.stage)).toEqual(["edit", "verify"]);
    });
  });

  test("连续同阶段消息合并为一段", ({ given, when, then }) => {
    let messages: RawMessage[] = [];

    given(/^连续两条读取类工具消息$/, () => {
      messages = [msg({ toolCalls: tool("read") }), msg({ toolCalls: tool("list") })];
    });

    when(/^调用 normalizeTrace$/, () => {
      trace = normalizeTrace(messages);
    });

    then(/^阶段应为 (\d+) 段且 messageIds 有 (\d+) 个$/, (segments: string, ids: string) => {
      expect(trace!.stages).toHaveLength(Number(segments));
      expect(trace!.stages[0].messageIds).toHaveLength(Number(ids));
    });
  });

  test("空输入得到空 trace", ({ given, when, then, and }) => {
    let messages: RawMessage[] = [];

    given(/^空消息数组$/, () => {
      messages = [];
    });

    when(/^调用 normalizeTrace$/, () => {
      trace = normalizeTrace(messages);
    });

    then(/^阶段与 input 都应为空$/, () => {
      expect(trace!.stages).toEqual([]);
      expect(trace!.input).toEqual([]);
    });

    and(/^truncated 应为 false$/, () => {
      expect(trace!.truncated).toBe(false);
    });
  });

  test("源码不包含 fs/http/DOM 导入", ({ given, when, then }) => {
    let files: string[] = [];

    given(/^gm-protocol 的 src 目录$/, () => {
      const dir = path.join(__dirname, "..", "..", "src");
      files = fs.readdirSync(dir).filter((name) => name.endsWith(".ts"));
    });

    when(/^扫描所有 \.ts 文件$/, () => {
      expect(files.length).toBeGreaterThan(0);
    });

    then(/^不应出现 fs\/http 导入或 document\/window 引用$/, () => {
      for (const name of files) {
        const text = fs.readFileSync(path.join(__dirname, "..", "..", "src", name), "utf8");
        expect(text).not.toMatch(/node:fs|node:http|from\s+["']fs["']|require\(["']fs["']\)/);
        expect(text).not.toMatch(/node:http|from\s+["']http["']|require\(["']http["']\)/);
        expect(text).not.toMatch(/\bdocument\.|\bwindow\./);
      }
    });
  });
});
