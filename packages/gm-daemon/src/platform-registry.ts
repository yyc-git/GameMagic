/**
 * The platform module registry now lives in `gm-flow-runtime` so the executor
 * and the daemon share one registry-driven view. This module is kept as the
 * daemon's stable entry point (tests and `paths.ts` import it here).
 */
export * from "../../gm-flow-runtime/src/registry";
