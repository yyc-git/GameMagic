/**
 * Minimal game-module protocol. A game module is a self-contained unit that
 * the game kernel drives every frame. This round only needs the three
 * lifecycle hooks; page modules (Page API) and JSON parameterisation are a
 * later round.
 */

export type GameModuleKind = "game.ui" | "game.logic";

export interface GameModuleContext {
  /** Reported so a faulty module can be traced back to its package. */
  moduleId: string;
  /** Frame delta in milliseconds (0 during init). */
  dt: number;
}

export interface GameModule {
  kind: GameModuleKind;
  id: string;
  init?(ctx: GameModuleContext): void;
  update?(dt: number, ctx: GameModuleContext): void;
  render?(ctx: GameModuleContext): void;
}
