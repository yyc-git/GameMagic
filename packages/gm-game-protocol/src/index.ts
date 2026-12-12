/**
 * Shared game-module protocol.
 *
 * This package holds only kind-agnostic game concepts. It never names a concrete
 * module id and never depends on a kind-specific package (page/logic). Kind
 * packages (`gm-game-protocol-page`, `gm-game-protocol-logic`) depend on this
 * one, never the other way around.
 */

/** The only two game module kinds. */
export type GameModuleKind = "game.page" | "game.logic";

/** UI hints carried by every game module definition. */
export interface GameModuleUi {
  action: boolean;
  panel?: string;
}

/**
 * The JSON shape of a game module's `module.json`. Kind-specific packages
 * narrow this further (e.g. `PageModuleDefinition` adds a `page` object).
 */
export interface GameModuleDefinition {
  id: string;
  kind: GameModuleKind;
  layer: "game";
  version: string;
  protocol: string;
  protocolRange?: string;
  params?: Record<string, unknown>;
  ui?: GameModuleUi;
  [extra: string]: unknown;
}

/** Runtime context handed to a game module hook. */
export interface GameContext {
  /** Reported so a faulty module can be traced back to its package. */
  moduleId: string;
  /** Frame delta in milliseconds (0 during init). */
  dt: number;
}
