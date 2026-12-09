/**
 * Internal stage/event -> user-facing product language.
 *
 * Everything in this module is a pure function: no fs, no DOM, no RPC. The UI
 * must never render raw event names, step ids or error codes in the main flow
 * panel (solution §13.4); those strings are only allowed behind the explicit
 * "显示技术细节" toggle.
 */

export type StageTone = "run" | "ok" | "warn" | "fail";

export interface StageLike {
  /** Stable stage key from a normalized trace segment (analyze/plan/...). */
  stage?: string;
  /** Internal step id from a `step.done` event (create-dir/copy-template/...). */
  step?: string;
  /** Internal event type (task.started/cage.check/...). */
  type?: string;
  /** Human title, used only as a fallback for display. */
  title?: string;
  /** Optional already-readable detail. Never agent reasoning. */
  detail?: string;
  /** Cage gate name, when known. */
  name?: string;
  /** 1..7 for cage gates. */
  checkId?: number;
  /** Generic id fallback (e.g. payload.id of a cage check). */
  id?: number;
  /** Gate / step result. */
  ok?: boolean;
  /** Gate was intentionally skipped instead of passing. */
  skipped?: boolean;
  /** A coarse status string, e.g. "fail". */
  status?: string;
}

export interface HumanStage {
  label: string;
  detail?: string;
  tone: StageTone;
}

/**
 * Cage gate names, read from packages/gm-daemon/src/cage.ts:25-33.
 * Keep this order; it is the real pipeline order (结构→范围→机制→依赖→类型→运行→测试).
 */
export const CAGE_CHECK_NAMES: Record<number, string> = {
  1: "结构",
  2: "范围",
  3: "机制",
  4: "依赖",
  5: "类型",
  6: "运行",
  7: "测试"
};

type Copy = { label: string; tone: StageTone };

const STEP_LABELS: Record<string, Copy> = {
  "create-dir": { label: "正在创建安全副本…", tone: "run" },
  "copy-template": { label: "正在准备项目文件…", tone: "run" },
  "snapshot-init": { label: "正在记录可撤销点…", tone: "run" },
  "replace-requirement": { label: "正在写入项目信息…", tone: "run" },
  "init-meta": { label: "正在初始化项目…", tone: "run" },
  snapshot: { label: "正在记录可撤销点…", tone: "run" },
  "start-server": { label: "正在启动游戏…", tone: "run" },
  "wait-ready": { label: "正在等待游戏就绪…", tone: "run" }
};

const ACTION_LABELS: Record<string, Copy> = {
  "work.create": { label: "正在创建安全副本…", tone: "run" },
  "work.apply": { label: "已应用到项目", tone: "ok" },
  "work.discard": { label: "已丢弃本次改动", tone: "ok" },
  "hermes.run": { label: "AI 正在按模板修改页面…", tone: "run" },
  "task.undo": { label: "已撤销", tone: "ok" },
  "task.redo": { label: "已重做", tone: "ok" }
};

const EVENT_LABELS: Record<string, Copy> = {
  "task.started": { label: "正在开始…", tone: "run" },
  "task.done": { label: "已完成", tone: "ok" },
  "task.undo": { label: "已撤销", tone: "ok" },
  "task.redo": { label: "已重做", tone: "ok" },
  "project.created": { label: "项目已创建", tone: "ok" },
  "project.revoked": { label: "项目已移除", tone: "ok" },
  "run.started": { label: "游戏已启动", tone: "ok" },
  "run.stopped": { label: "游戏已停止", tone: "ok" },
  "deploy.started": { label: "正在部署…", tone: "run" },
  "deploy.done": { label: "部署完成", tone: "ok" },
  "deploy.failed": { label: "部署失败，请稍后重试", tone: "fail" },
  "ai.run.started": { label: "AI 正在按模板修改页面…", tone: "run" },
  "ai.run.finished": { label: "AI 处理完成", tone: "ok" },
  "ai.run.failed": { label: "未能完成", tone: "fail" },
  "ai.patch.ready": { label: "已生成改动，等待确认", tone: "warn" },
  "ai.patch.applied": { label: "已应用到项目", tone: "ok" },
  "ai.patch.failed": { label: "未能完成", tone: "fail" },
  "ai.patch.discarded": { label: "已丢弃本次改动", tone: "ok" },
  "cage.passed": { label: "安全检查全部通过", tone: "ok" },
  "cage.blocked": { label: "改动范围不合规，已被拦下", tone: "fail" },
  "error.create": { label: "创建未完成，请重试", tone: "fail" },
  "error.run": { label: "启动未完成，请重试", tone: "fail" },
  "error.deploy": { label: "部署未完成，请重试", tone: "fail" },
  "error.rpc": { label: "操作未完成，请重试", tone: "fail" }
};

const SEGMENT_LABELS: Record<string, Copy> = {
  analyze: { label: "正在阅读项目…", tone: "run" },
  plan: { label: "正在规划改动…", tone: "run" },
  edit: { label: "AI 正在按模板修改页面…", tone: "run" },
  verify: { label: "正在检查改动…", tone: "run" },
  done: { label: "已完成", tone: "ok" }
};

function cageStage(id: number, stage: StageLike): HumanStage {
  const safeId = id >= 1 && id <= 7 ? id : 0;
  const name = CAGE_CHECK_NAMES[safeId] ?? stage.name ?? "检查";
  const skipped = stage.skipped === true;
  const failed = stage.ok === false;
  const mark = skipped ? "（已跳过）" : failed ? " ✗" : " ✓";
  return {
    label: `检查 ${safeId}/7：${name}${mark}`,
    tone: skipped ? "warn" : failed ? "fail" : "ok"
  };
}

/** Translate a stage/step/event descriptor into product language. */
export function humanizeStage(stage: StageLike): HumanStage {
  if (!stage) {
    return { label: "处理中…", tone: "run" };
  }

  const step = String(stage.step ?? "");
  if (step && STEP_LABELS[step]) {
    return { ...STEP_LABELS[step] };
  }
  if (step && ACTION_LABELS[step]) {
    return { ...ACTION_LABELS[step] };
  }

  const type = String(stage.type ?? "");
  if (type === "step.done" && step && ACTION_LABELS[step]) {
    return { ...ACTION_LABELS[step] };
  }
  if (type === "cage.check") {
    const id = Number(stage.checkId ?? stage.id ?? 0);
    return cageStage(id, stage);
  }
  if (type && EVENT_LABELS[type]) {
    return { ...EVENT_LABELS[type] };
  }

  const key = String(stage.stage ?? "");
  if (key && SEGMENT_LABELS[key]) {
    return { ...SEGMENT_LABELS[key] };
  }
  if (key && ACTION_LABELS[key]) {
    return { ...ACTION_LABELS[key] };
  }

  if (stage.ok === false || stage.status === "fail") {
    return { label: "操作未完成，请重试", tone: "fail" };
  }
  if (stage.ok === true) {
    return { label: stage.detail || "已完成", tone: "ok" };
  }
  if (stage.detail) {
    return { label: stage.detail, tone: "run" };
  }
  return { label: "处理中…", tone: "run" };
}

export interface EventLike {
  seq?: number;
  type?: string;
  payload?: Record<string, unknown>;
}

/** Build a StageLike from a raw event so the UI can reuse humanizeStage. */
export function humanizeEvent(event: EventLike): HumanStage {
  const payload = event.payload ?? {};
  const stage: StageLike = { type: event.type };
  if (event.type === "step.done" && typeof payload.step === "string") {
    stage.step = payload.step;
  }
  if (event.type === "cage.check") {
    stage.checkId = typeof payload.id === "number" ? payload.id : Number(payload.id);
    stage.id = stage.checkId;
    stage.ok = payload.ok === true;
    stage.skipped = payload.skipped === true;
    if (typeof payload.name === "string") {
      stage.name = payload.name;
    }
  }
  const base = humanizeStage(stage);
  if (event.type === "ai.run.failed" || event.type === "ai.patch.failed") {
    const reason =
      typeof payload.reason === "string"
        ? payload.reason
        : typeof payload.error === "string"
          ? payload.error
          : "";
    if (reason) {
      const readable = humanizeError(reason, reason);
      return { ...base, label: `${base.label}：${readable}` };
    }
  }
  return base;
}

// Never leak agent thinking or tool payloads, even inside technical details.
const HIDDEN_TECH_KEYS = new Set([
  "prompt",
  "reasoning",
  "reasoningContent",
  "reasoningDetails",
  "thinking",
  "messages",
  "raw",
  "toolCalls",
  "toolName",
  "content"
]);

function scrubTechnical(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubTechnical(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (HIDDEN_TECH_KEYS.has(key)) {
        continue;
      }
      out[key] = scrubTechnical(item, depth + 1);
    }
    return out;
  }
  return value;
}

/** One line for the collapsed technical panel: event type + scrubbed payload. */
export function technicalLine(event: EventLike): string {
  const payload = scrubTechnical(event.payload ?? {});
  return `#${event.seq ?? "?"} ${event.type ?? "event"} ${JSON.stringify(payload)}`;
}

const ERROR_LABELS: Record<string, string> = {
  E_CAPABILITY_UNMATCHED:
    "这个需求还做不到。当前支持：①在页面增加一段描述文字 ②删除已增加的文字",
  E_CAPABILITY_PARAM_MISSING: "请说明要加什么文字",
  E_CAPABILITY_PARAM_INVALID: "文字内容不合规，请修改后重试",
  E_CAPABILITY_TARGET_MISSING: "页面结构不符合预期，暂时无法修改",
  E_CONFLICT: "本次改动有冲突，请重试",
  E_CAGE_REQUIRED: "改动范围不合规，已被拦下",
  E_NOT_FOUND: "找不到目标内容，请重试",
  E_INTERNAL: "操作未完成，请重试",
  hermes_missing: "AI 助手未就绪，请稍后重试",
  timeout: "AI 处理超时，请稍后重试",
  nonzero_exit: "AI 执行失败，请稍后重试",
  no_session: "AI 会话未建立，请稍后重试",
  empty_messages: "AI 没有返回结果，请稍后重试",
  path_escape: "改动路径不合规，已被拦下",
  no_changes: "没有产生可应用的改动"
};

/**
 * Translate an internal error code into a readable reason. Unknown codes always
 * collapse to a generic message; the raw code is never returned here so it can
 * only appear inside the collapsed technical details panel.
 */
export function humanizeError(code: string, raw?: string): string {
  const key = String(code ?? "").trim();
  if (key && ERROR_LABELS[key]) {
    return ERROR_LABELS[key];
  }
  // Some callers pass a raw message that embeds a known code.
  for (const candidate of Object.keys(ERROR_LABELS)) {
    if (raw && raw.includes(candidate)) {
      return ERROR_LABELS[candidate];
    }
  }
  return "操作未完成，请重试";
}
