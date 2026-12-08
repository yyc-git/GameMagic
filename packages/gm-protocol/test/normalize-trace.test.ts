import * as fs from "node:fs";
import * as path from "node:path";
import { normalizeTrace, type RawMessage } from "../src";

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

describe("normalizeTrace (pure)", () => {
  test("maps a full run to analyze → plan → edit → verify → done", () => {
    const trace = normalizeTrace([
      msg({ role: "user", content: "把首页标题改成测试标题" }),
      msg({ toolCalls: tool("read") }),
      msg({ reasoning: "先规划步骤，然后修改首页标题。" }),
      msg({ toolCalls: tool("write") }),
      msg({ toolCalls: tool("run") }),
      msg({ content: "已完成：首页标题已更新为测试标题。" })
    ]);

    expect(trace.stages.map((s) => s.stage)).toEqual([
      "analyze",
      "plan",
      "edit",
      "verify",
      "done"
    ]);
    expect(trace.input).toHaveLength(1);
    expect(trace.input[0].kind).toBe("content");
    expect(trace.input[0].text).toContain("测试标题");
  });

  test("keeps the user prompt in input and out of stages", () => {
    const trace = normalizeTrace([msg({ role: "user", content: "只改标题" })]);
    expect(trace.stages).toEqual([]);
    expect(trace.input).toHaveLength(1);
    expect(trace.input[0].role).toBe("user");
  });

  test("observation tools map to analyze with high confidence", () => {
    const trace = normalizeTrace([msg({ toolCalls: tool("grep") })]);
    expect(trace.stages).toHaveLength(1);
    expect(trace.stages[0].stage).toBe("analyze");
    expect(trace.stages[0].confidence).toBe("high");
  });

  test("unknown tools fall back to analyze with low confidence and keep raw", () => {
    const trace = normalizeTrace([msg({ toolCalls: tool("teleport") })]);
    expect(trace.stages[0].stage).toBe("analyze");
    expect(trace.stages[0].confidence).toBe("low");
    expect(trace.stages[0].raw.length).toBeGreaterThan(0);
  });

  test("reasoning after an edit maps to verify", () => {
    const trace = normalizeTrace([
      msg({ toolCalls: tool("write") }),
      msg({ reasoning: "再检查一下改动是否正确。" })
    ]);
    expect(trace.stages.map((s) => s.stage)).toEqual(["edit", "verify"]);
  });

  test("consecutive same-stage messages are merged into one segment", () => {
    const trace = normalizeTrace([
      msg({ toolCalls: tool("read") }),
      msg({ toolCalls: tool("list") })
    ]);
    expect(trace.stages).toHaveLength(1);
    expect(trace.stages[0].messageIds).toHaveLength(2);
  });

  test("empty input yields an empty trace", () => {
    const trace = normalizeTrace([]);
    expect(trace.stages).toEqual([]);
    expect(trace.input).toEqual([]);
    expect(trace.truncated).toBe(false);
  });

  test("source stays free of fs/http/DOM imports", () => {
    const dir = path.join(__dirname, "..", "src");
    const files = fs.readdirSync(dir).filter((name) => name.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      const text = fs.readFileSync(path.join(dir, name), "utf8");
      expect(text).not.toMatch(/node:fs|node:http|from\s+["']fs["']|require\(["']fs["']\)/);
      expect(text).not.toMatch(/node:http|from\s+["']http["']|require\(["']http["']\)/);
      expect(text).not.toMatch(/\bdocument\.|\bwindow\./);
    }
  });
});
