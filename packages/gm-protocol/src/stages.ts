export const STAGES = {
  analyze: "分析",
  plan: "规划",
  edit: "编辑",
  verify: "校验",
  done: "完成"
} as const;

export type StageKey = keyof typeof STAGES;
export type Stage = StageKey;

export function stageLabel(stage: StageKey): string {
  return STAGES[stage];
}

export function isStage(value: unknown): value is StageKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(STAGES, value);
}
