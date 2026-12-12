import type { GameModuleDefinition } from "gm-game-protocol";

/** A single panel declared by a page module. */
export interface GamePagePanel {
  id: string;
  label: string;
}

/**
 * The `page` object a `game.page` module.json carries. This is data only: the
 * game kernel's renderer turns it into output, the module never ships code.
 */
export interface GamePageDefinition {
  title: string;
  panels: GamePagePanel[];
}

/** A game module definition narrowed to the page kind. */
export interface PageModuleDefinition extends GameModuleDefinition {
  kind: "game.page";
  page: GamePageDefinition;
}

export function isGamePageDefinition(value: unknown): value is GamePageDefinition {
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as { title?: unknown; panels?: unknown };
  if (typeof candidate.title !== "string" || !Array.isArray(candidate.panels)) {
    return false;
  }
  return candidate.panels.every((panel) => {
    if (!panel || typeof panel !== "object") {
      return false;
    }
    const entry = panel as { id?: unknown; label?: unknown };
    return typeof entry.id === "string" && typeof entry.label === "string";
  });
}

export function isPageModuleDefinition(value: unknown): value is PageModuleDefinition {
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as { kind?: unknown; page?: unknown };
  return candidate.kind === "game.page" && isGamePageDefinition(candidate.page);
}
