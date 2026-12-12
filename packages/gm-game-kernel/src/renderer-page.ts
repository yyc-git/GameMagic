import type { GameModuleDefinition } from "gm-game-protocol";
import {
  isPageModuleDefinition,
  type GamePagePanel,
  type PageModuleDefinition
} from "gm-game-protocol-page";

export const GAME_PAGE_INVALID = "E_GAME_PAGE_INVALID";

export interface RenderedPage {
  page: string;
  title: string;
  panels: GamePagePanel[];
}

/**
 * Minimal page renderer: turn a `game.page` module definition into a plain
 * structure. It deliberately does not touch a real DOM; the UI layer can consume
 * the structure later.
 */
export function renderPageDefinition(definition: GameModuleDefinition): RenderedPage {
  if (!isPageModuleDefinition(definition)) {
    throw new Error(`${GAME_PAGE_INVALID}: module ${definition.id}`);
  }
  const page = definition as PageModuleDefinition;
  const params = (definition.params ?? {}) as { page?: unknown };
  return {
    page: typeof params.page === "string" ? params.page : "home",
    title: page.page.title,
    panels: page.page.panels.map((panel) => ({ id: panel.id, label: panel.label }))
  };
}
