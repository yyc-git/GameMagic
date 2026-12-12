import type { ModContext, PlatformModuleDefinition, PlatformModuleStep } from "gm-protocol";
import { OPS } from "./ops";
import { validateDefinition, validateParams } from "./validate";

export interface OpContext {
  ctx: ModContext;
  def: PlatformModuleDefinition;
  step: PlatformModuleStep;
  /** Static params declared on the step in `src/module.json`. */
  params: Record<string, unknown>;
  /** Caller params after schema defaults + validation. */
  invocation: Record<string, unknown>;
  /** Shared, per-run scratch space for step-to-step results. */
  state: Record<string, unknown>;
  registerCleanup(fn: () => void | Promise<void>): void;
}

export interface OpResult {
  detail?: unknown;
  warning?: string;
}

export type OpHandler = (input: OpContext) => OpResult | Promise<OpResult>;

export interface RunError {
  code: string;
  message: string;
  detail?: unknown;
}

export interface StepOutcome {
  ok: boolean;
  status: "done" | "skipped" | "failed";
  stepId: string;
  op: string;
  required: boolean;
  detail?: unknown;
  warning?: string;
  error?: RunError;
}

export interface ModuleRunResult {
  ok: boolean;
  steps: StepOutcome[];
  failedStep?: string;
  error?: RunError;
  state: Record<string, unknown>;
  params: Record<string, unknown>;
  warnings: string[];
}

export interface RunOptions {
  initialState?: Record<string, unknown>;
}

function toRunError(err: unknown): RunError {
  if (err && typeof err === "object") {
    const candidate = err as { code?: unknown; message?: unknown; detail?: unknown };
    return {
      code: typeof candidate.code === "string" ? candidate.code : "E_STEP_FAILED",
      message:
        typeof candidate.message === "string" ? candidate.message : String(err),
      detail: candidate.detail
    };
  }
  return { code: "E_STEP_FAILED", message: String(err) };
}

function whenMatches(step: PlatformModuleStep, invocation: Record<string, unknown>): boolean {
  if (!step.when) {
    return true;
  }
  return invocation[step.when.param] === step.when.equals;
}

/**
 * Emit the per-step progress event. Event delivery is best effort: a broken
 * event sink must never change whether the step itself ran.
 */
async function emitStepDone(
  ctx: ModContext,
  outcome: StepOutcome,
  durationMs: number
): Promise<void> {
  try {
    await ctx.append("step.done", {
      step: outcome.stepId,
      stepId: outcome.stepId,
      op: outcome.op,
      ok: outcome.ok,
      status: outcome.status,
      durationMs
    });
  } catch {
    // Progress reporting is not part of the step contract.
  }
}

async function runCleanups(cleanups: Array<() => void | Promise<void>>): Promise<void> {
  for (const cleanup of cleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch {
      // Cleanup is best effort; it must never mask the primary step result.
    }
  }
}

/**
 * Execute a step list against the fixed op registry. Used directly by the
 * definition loader and by `runModule`; unknown ops are always fatal, never
 * skipped silently.
 */
export async function executeSteps(
  def: PlatformModuleDefinition,
  ctx: ModContext,
  invocation: Record<string, unknown>,
  options: RunOptions = {}
): Promise<ModuleRunResult> {
  const state: Record<string, unknown> = { ...(options.initialState ?? {}) };
  const warnings: string[] = [];
  const outcomes: StepOutcome[] = [];
  const cleanups: Array<() => void | Promise<void>> = [];
  let failedStep: string | undefined;
  let failure: RunError | undefined;

  for (const step of def.steps) {
    const required = step.required !== false;
    if (!whenMatches(step, invocation)) {
      const outcome: StepOutcome = {
        ok: true,
        status: "skipped",
        stepId: step.id,
        op: step.op,
        required,
        detail: { reason: "when", when: step.when }
      };
      outcomes.push(outcome);
      await emitStepDone(ctx, outcome, 0);
      continue;
    }

    const handler: OpHandler | undefined = Object.prototype.hasOwnProperty.call(OPS, step.op)
      ? OPS[step.op]
      : undefined;
    if (!handler) {
      const error: RunError = {
        code: "E_UNKNOWN_OP",
        message: `未知步骤 op: ${step.op}`,
        detail: { stepId: step.id, op: step.op }
      };
      const outcome: StepOutcome = {
        ok: false,
        status: "failed",
        stepId: step.id,
        op: step.op,
        required,
        error
      };
      outcomes.push(outcome);
      await emitStepDone(ctx, outcome, 0);
      failedStep = step.id;
      failure = error;
      break;
    }

    const startedAt = Date.now();
    try {
      const result = await handler({
        ctx,
        def,
        step,
        params: (step.params ?? {}) as Record<string, unknown>,
        invocation,
        state,
        registerCleanup: (fn) => cleanups.push(fn)
      });
      const outcome: StepOutcome = {
        ok: true,
        status: "done",
        stepId: step.id,
        op: step.op,
        required,
        detail: result.detail,
        warning: result.warning
      };
      outcomes.push(outcome);
      await emitStepDone(ctx, outcome, Date.now() - startedAt);
    } catch (err) {
      const error = toRunError(err);
      const canSkip = !required || step.onError === "continue";
      if (canSkip) {
        const warning = `${step.id}: ${error.message}`;
        warnings.push(warning);
        const outcome: StepOutcome = {
          ok: false,
          status: "failed",
          stepId: step.id,
          op: step.op,
          required,
          error,
          warning
        };
        outcomes.push(outcome);
        await emitStepDone(ctx, outcome, Date.now() - startedAt);
        continue;
      }
      const outcome: StepOutcome = {
        ok: false,
        status: "failed",
        stepId: step.id,
        op: step.op,
        required,
        error
      };
      outcomes.push(outcome);
      await emitStepDone(ctx, outcome, Date.now() - startedAt);
      failedStep = step.id;
      failure = error;
      break;
    }
  }

  await runCleanups(cleanups);

  return {
    ok: failedStep === undefined,
    steps: outcomes,
    failedStep,
    error: failure,
    state,
    params: invocation,
    warnings
  };
}

function invalid(
  code: string,
  message: string,
  detail: unknown,
  params: Record<string, unknown>
): ModuleRunResult {
  return {
    ok: false,
    steps: [],
    error: { code, message, detail },
    state: {},
    params,
    warnings: []
  };
}

/**
 * Validate a merged package definition + caller params, then run its steps in
 * order. Validation failures never execute a step (`E_INVALID_MODULE`,
 * `E_BAD_PARAMS`).
 */
export async function runModule(
  def: PlatformModuleDefinition,
  ctx: ModContext,
  params: Record<string, unknown> = {},
  options: RunOptions = {}
): Promise<ModuleRunResult> {
  const definition = validateDefinition(def);
  if (!definition.ok) {
    return invalid(
      "E_INVALID_MODULE",
      "模组定义无效",
      definition.errors,
      params ?? {}
    );
  }

  const paramCheck = validateParams(def.params, params ?? {});
  if (!paramCheck.ok) {
    return invalid(
      "E_BAD_PARAMS",
      "调用参数不符合模组定义",
      paramCheck.errors,
      (paramCheck.value ?? {}) as Record<string, unknown>
    );
  }

  return executeSteps(
    def,
    ctx,
    (paramCheck.value ?? {}) as Record<string, unknown>,
    options
  );
}
