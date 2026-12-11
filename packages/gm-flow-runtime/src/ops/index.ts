import type { OpHandler } from "../executor";
import { projectOps } from "./project";
import { assetOps } from "./asset";
import { editOps } from "./edit";
import { cageOps } from "./cage";
import { previewOps } from "./preview";
import { assertOps } from "./assert";
import { reviewOps } from "./review";
import { procOps } from "./proc";
import { healthOps } from "./health";
import { verifyOps } from "./verify";
import { runOps } from "./run";

/**
 * The fixed capability table. Definitions may only reference ops listed here;
 * any other op is rejected at load time and is fatal during execution.
 */
export const OPS: Record<string, OpHandler> = {
  ...projectOps,
  ...assetOps,
  ...editOps,
  ...cageOps,
  ...previewOps,
  ...assertOps,
  ...reviewOps,
  ...procOps,
  ...healthOps,
  ...verifyOps,
  ...runOps
};

export function isKnownOp(op: string): boolean {
  return Object.prototype.hasOwnProperty.call(OPS, op);
}

export type { OpContext, OpHandler, OpResult } from "../executor";
