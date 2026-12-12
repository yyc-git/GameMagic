/**
 * Re-export of the game-module protocol. The shapes live in
 * `gm-game-protocol` so kinds stay independent of the kernel.
 */
export type {
  GameContext,
  GameModuleDefinition,
  GameModuleKind,
  GameModuleUi
} from "gm-game-protocol";

import type { GameContext, GameModuleKind } from "gm-game-protocol";

/** Backwards-compatible alias used by the kernel loop. */
export type GameModuleContext = GameContext;

/**
 * A runnable game module instance. Data-only modules still participate in the
 * lifecycle; kind-specific behaviour is supplied by the kernel renderer.
 */
export interface GameModule {
  kind: GameModuleKind;
  id: string;
  init?(ctx: GameContext): void;
  update?(dt: number, ctx: GameContext): void;
  render?(ctx: GameContext): unknown;
}
