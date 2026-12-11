export {
  executeSteps,
  runModule,
  type ModuleRunResult,
  type OpContext,
  type OpHandler,
  type OpResult,
  type RunError,
  type RunOptions,
  type StepOutcome
} from "./executor";
export { mergeModuleDefinition } from "./definition";
export { validateDefinition, validateParams } from "./validate";
export type { DefinitionValidation, ParamsValidation, ValidationIssue } from "./validate";
export { OPS, isKnownOp } from "./ops";
export type {
  ActionProposal,
  CapabilityMatch,
  CapabilityRule,
  CapabilityRules
} from "./ops/capability";
