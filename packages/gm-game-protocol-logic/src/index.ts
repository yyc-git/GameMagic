import type { GameModuleDefinition } from "gm-game-protocol";

/**
 * A game module definition narrowed to the logic kind. This round only defines
 * the shape; no logic module is implemented yet.
 */
export interface LogicModuleDefinition extends GameModuleDefinition {
  kind: "game.logic";
}

export function isLogicModuleDefinition(value: unknown): value is LogicModuleDefinition {
  return Boolean(value) && typeof value === "object" && (value as { kind?: unknown }).kind === "game.logic";
}
