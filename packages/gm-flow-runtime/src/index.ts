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
export {
  runKind,
  resolveKind,
  KIND_PACKAGES,
  platformKindExecutors,
  loadKindDefinition,
  createEditKind,
  createProjectKind,
  createRunKind
} from "./kinds";
export type { KindInput } from "./kinds";
export type { EditProposalResult } from "./kinds/edit";
export type { ProjectRunResult } from "./kinds/project";
export type { RunKindResult } from "./kinds/run";
export { platformEdit, platformProject, platformRun } from "./compat";
export { validateDefinition, validateParams } from "./validate";
export type { DefinitionValidation, ParamsValidation, ValidationIssue } from "./validate";
export { OPS, isKnownOp } from "./ops";
export {
  applyProposalToHtml,
  buildProposal,
  matchCapability
} from "./ops/capability";
export type {
  ActionProposal,
  CapabilityMatch,
  CapabilityRule,
  CapabilityRules
} from "./ops/capability";
