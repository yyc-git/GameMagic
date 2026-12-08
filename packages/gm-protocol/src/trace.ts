import type { StageKey } from "./stages";
import { STAGES } from "./stages";

export type RawRole = "user" | "assistant" | "tool" | "system";

export interface RawMessage {
  id: string;
  role: RawRole;
  content: string | null;
  reasoning: string | null;
  reasoningContent: string | null;
  reasoningDetails: unknown;
  toolCalls: unknown;
  toolName: string | null;
  displayKind: string | null;
  ts: string;
}

export interface RawChunk {
  role: RawRole;
  kind: "reasoning" | "content" | "tool_call" | "tool_result";
  text: string;
  toolName?: string;
  ts: string;
}

export interface StageSegment {
  stage: StageKey;
  title: string;
  summary: string;
  startTs: string;
  endTs: string;
  messageIds: string[];
  raw: RawChunk[];
  confidence: "high" | "low";
}

export interface AiTrace {
  runId: string;
  sessionId: string;
  stages: StageSegment[];
  input: RawChunk[];
  truncated: boolean;
}

export type PlatformStep = StageSegment;

// Tool names differ across agents. Keep the platform vocabulary broad and
// fall back to `analyze/low` for anything unknown so no information is lost.
const OBSERVE_TOOLS = new Set([
  "read",
  "list",
  "glob",
  "grep",
  "search",
  "ls",
  "cat",
  "read_file",
  "read_many_files",
  "search_files",
  "list_directory",
  "list_files",
  "view",
  "open",
  "head",
  "tail",
  "stat",
  "find"
]);

const EDIT_TOOLS = new Set([
  "write",
  "edit",
  "apply_patch",
  "mkdir",
  "rm",
  "mv",
  "cp",
  "patch",
  "write_file",
  "edit_file",
  "create_file",
  "delete_file",
  "move_file",
  "copy_file",
  "replace"
]);

const VERIFY_TOOLS = new Set([
  "run",
  "exec",
  "test",
  "build",
  "lint",
  "check",
  "tsc",
  "shell",
  "bash",
  "run_command",
  "execute",
  "exec_command",
  "command",
  "verify"
]);

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function toolCallNames(toolCalls: unknown): string[] {
  if (!Array.isArray(toolCalls)) {
    return [];
  }
  const names: string[] = [];
  for (const call of toolCalls) {
    if (typeof call === "string") {
      if (call) {
        names.push(call);
      }
      continue;
    }
    if (call && typeof call === "object") {
      const record = call as Record<string, unknown>;
      const fn = record.function as Record<string, unknown> | undefined;
      const name = record.name ?? fn?.name ?? record.tool_name;
      if (typeof name === "string" && name) {
        names.push(name);
      }
    }
  }
  return names;
}

function reasoningText(message: RawMessage): string {
  const details = message.reasoningDetails;
  if (details) {
    if (typeof details === "string" && details.trim()) {
      return details;
    }
    if (Array.isArray(details)) {
      const parts = details
        .map((item) => {
          if (typeof item === "string") {
            return item;
          }
          if (item && typeof item === "object" && typeof (item as { text?: unknown }).text === "string") {
            return (item as { text: string }).text;
          }
          return "";
        })
        .filter(Boolean);
      if (parts.length) {
        return parts.join("\n");
      }
    }
    if (typeof details === "object" && typeof (details as { text?: unknown }).text === "string") {
      return (details as { text: string }).text;
    }
  }
  return asString(message.reasoning) || asString(message.reasoningContent);
}

function stageForTools(names: string[]): { stage: StageKey; confidence: "high" | "low" } {
  if (!names.length) {
    return { stage: "analyze", confidence: "low" };
  }
  const lower = names.map((name) => name.toLowerCase());
  if (lower.some((name) => EDIT_TOOLS.has(name))) {
    return { stage: "edit", confidence: "high" };
  }
  if (lower.some((name) => VERIFY_TOOLS.has(name))) {
    return { stage: "verify", confidence: "high" };
  }
  if (lower.some((name) => OBSERVE_TOOLS.has(name))) {
    return { stage: "analyze", confidence: "high" };
  }
  return { stage: "analyze", confidence: "low" };
}

function firstSentence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) {
    return "";
  }
  const match = /^(.{0,80}?[。！？.!?\n])/.exec(trimmed);
  return (match ? match[1] : trimmed.slice(0, 80)).trim();
}

export function normalizeTrace(messages: RawMessage[]): AiTrace {
  const list = Array.isArray(messages) ? messages : [];
  const stages: StageSegment[] = [];
  const input: RawChunk[] = [];

  const nextToolStage: Array<StageKey | null> = new Array(list.length).fill(null);
  let upcoming: StageKey | null = null;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    nextToolStage[i] = upcoming;
    const names = toolCallNames(list[i].toolCalls);
    if (names.length) {
      upcoming = stageForTools(names).stage;
    }
  }

  let lastEditIndex = -1;
  let lastAssistantContentIndex = -1;
  for (let i = 0; i < list.length; i += 1) {
    const names = toolCallNames(list[i].toolCalls).map((name) => name.toLowerCase());
    if (names.some((name) => EDIT_TOOLS.has(name))) {
      lastEditIndex = i;
    }
    if (list[i].role === "assistant" && asString(list[i].content).trim()) {
      lastAssistantContentIndex = i;
    }
  }

  let hasEdited = false;
  let hasObserved = false;
  let current: StageSegment | null = null;

  for (let i = 0; i < list.length; i += 1) {
    const message = list[i];
    const ts = message.ts;

    if (message.role === "user") {
      input.push({ role: "user", kind: "content", text: asString(message.content), ts });
      continue;
    }

    const names = toolCallNames(message.toolCalls);
    const reasoning = reasoningText(message);
    const content = asString(message.content);

    let stage: StageKey | null = null;
    let confidence: "high" | "low" = "high";
    const raw: RawChunk[] = [];

    if (names.length) {
      const decided = stageForTools(names);
      stage = decided.stage;
      confidence = decided.confidence;
      const lowerNames = names.map((name) => name.toLowerCase());
      const onlyObserve = lowerNames.every((name) => OBSERVE_TOOLS.has(name));
      if (hasEdited && onlyObserve) {
        stage = "verify";
        confidence = "high";
      }
      raw.push({
        role: message.role,
        kind: "tool_call",
        text: names.join(", "),
        toolName: names[0],
        ts
      });
    } else if (reasoning) {
      if (hasEdited) {
        stage = "verify";
      } else if (hasObserved && nextToolStage[i] === "edit") {
        stage = "plan";
      } else {
        stage = "analyze";
      }
      raw.push({ role: message.role, kind: "reasoning", text: reasoning, ts });
    } else if (message.role === "tool") {
      stage = current ? current.stage : "analyze";
      confidence = "low";
      if (content) {
        raw.push({ role: "tool", kind: "tool_result", text: content, ts });
      }
    } else if (content) {
      if (i === lastAssistantContentIndex && lastEditIndex >= 0 && i > lastEditIndex) {
        stage = "done";
      } else {
        stage = current ? current.stage : "analyze";
        confidence = "low";
      }
      raw.push({ role: message.role, kind: "content", text: content, ts });
    }

    if (names.length) {
      const lower = names.map((name) => name.toLowerCase());
      if (lower.some((name) => EDIT_TOOLS.has(name))) {
        hasEdited = true;
      }
      if (lower.some((name) => OBSERVE_TOOLS.has(name))) {
        hasObserved = true;
      }
    }

    if (!stage) {
      continue;
    }

    if (!current || current.stage !== stage) {
      current = {
        stage,
        title: "",
        summary: "",
        startTs: ts,
        endTs: ts,
        messageIds: [],
        raw: [],
        confidence
      };
      stages.push(current);
    } else if (confidence === "low") {
      current.confidence = "low";
    }

    current.messageIds.push(message.id);
    current.endTs = ts;
    for (const chunk of raw) {
      current.raw.push(chunk);
    }

    if (!current.title) {
      const reasoningChunk = current.raw.find((chunk) => chunk.kind === "reasoning");
      const toolChunk = current.raw.find((chunk) => chunk.kind === "tool_call");
      if (reasoningChunk) {
        current.title = firstSentence(reasoningChunk.text);
      } else if (toolChunk) {
        current.title = toolChunk.toolName ?? toolChunk.text;
      } else {
        current.title = STAGES[stage];
      }
    }
    if (!current.summary) {
      const textChunk = current.raw.find(
        (chunk) => chunk.kind === "reasoning" || chunk.kind === "content"
      );
      current.summary = (textChunk ? textChunk.text : current.title).slice(0, 140);
    }
  }

  return {
    runId: "",
    sessionId: "",
    stages,
    input,
    truncated: false
  };
}
