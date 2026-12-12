import type { ModContext } from "gm-protocol";
import type { ActionProposal } from "./ops/capability";
import { createEditKind, createProjectKind, createRunKind, resolveKind } from "./kinds";

/**
 * Compatibility surfaces for callers that used to import the deleted module
 * `index.ts` files (`flow-*` / `platform-*`). Each accessor resolves the
 * on-disk module definition lazily so a caller setting `GM_REPO_ROOT` after
 * import (as the tests do) still gets the right definition.
 */
export const platformProject = {
  run(ctx: ModContext, params?: Record<string, unknown>) {
    return createProjectKind(resolveKind("platform.project")).run(ctx, params);
  }
};

export const platformRun = {
  run(ctx: ModContext, params?: Record<string, unknown>) {
    return createRunKind(resolveKind("platform.run")).run(ctx, params);
  }
};

export const platformEdit = {
  run(ctx: ModContext, prompt: string) {
    return createEditKind(resolveKind("platform.edit")).run(ctx, prompt);
  },
  applyProposal(ctx: ModContext, proposal: ActionProposal) {
    return createEditKind(resolveKind("platform.edit")).applyProposal(ctx, proposal);
  },
  apply(ctx: ModContext, runId: string, scope?: string[]) {
    return createEditKind(resolveKind("platform.edit")).apply(ctx, runId, scope);
  },
  discard(ctx: ModContext, runId: string) {
    return createEditKind(resolveKind("platform.edit")).discard(ctx, runId);
  }
};
