import type { WorkDiffResult } from "gm-protocol";
import type { CageSpec, Patch, WorkCageApplyResult } from "gm-protocol-edit";
import { RPC } from "gm-protocol";
import type { OpContext, OpHandler, OpResult } from "../executor";
import {
  applyProposalToHtmlText,
  candidateHtml,
  evaluateAppendIntent,
  readProject,
  renderVisibleText,
  runProductAssertion
} from "./assert";
import { stopPreview } from "./preview";
import { asRecord, opFail, stringValue } from "./util";

const PLACEHOLDER = /\{\{[A-Za-z0-9_]+\}\}/;
const TEST_PATH = /(^|\/)(test|tests|spec|specs)\/|\.(feature|steps\.ts|test\.ts|spec\.ts)$/i;
const WEAKENED = [
  /expect\s*\(\s*true\s*\)/,
  /expect\s*\(\s*1\s*\)\s*\.\s*toBe\s*\(\s*1\s*\)/,
  /expect\s*\(\s*true\s*\)\s*\.\s*toBe\s*\(\s*true\s*\)/,
  /expect\s*\(\s*(?:0|1|false|null|undefined)\s*\)/,
  /expect\s*\(\s*["'`]{2}\s*\)/,
  /expect\.assertions\s*\(\s*0\s*\)/,
  /\.skip\s*\(/,
  /\bxit\s*\(/,
  /\bxdescribe\s*\(/,
  /test\.todo\s*\(/
];

function isTestPath(path: string): boolean {
  return TEST_PATH.test(path);
}

/**
 * A4 target markers: the changed tests must mention the concrete thing the
 * user asked for, not merely "some test changed". Data-driven from the
 * proposal so the runtime holds no capability-specific words of its own.
 */
function targetMarkers(proposal: Record<string, unknown>): string[] {
  const target = asRecord(proposal.target);
  const params = asRecord(proposal.params);
  const markers = new Set<string>();
  // Both ops must point at the same concrete thing the user asked for. For an
  // append that means the new text *and* the container selector; for a remove
  // it means the selector that identifies the nodes.
  const text = stringValue(params.text);
  if (text && text.trim()) {
    markers.add(text.trim());
  }
  const selector = stringValue(target.selector);
  if (selector && selector.trim()) {
    markers.add(selector);
    if (selector.startsWith("[") && selector.endsWith("]")) {
      markers.add(selector.slice(1, -1));
    }
  }
  return [...markers];
}

function unverifiableMarker(
  proposal: Record<string, unknown>
): TestAuditFailure | undefined {
  const target = asRecord(proposal.target);
  const params = asRecord(proposal.params);
  if (target.op === "append" && !stringValue(params.text)?.trim()) {
    return {
      code: "E_REVIEW_UNVERIFIABLE",
      message: "改动提案缺少目标文字，测试无法验证",
      detail: { reason: "missing-text", target }
    };
  }
  if (!stringValue(target.selector)?.trim()) {
    return {
      code: "E_REVIEW_UNVERIFIABLE",
      message: "改动提案缺少目标选择器，测试无法验证",
      detail: { reason: "missing-selector", target }
    };
  }
  return undefined;
}

async function reviewFail(
  input: OpContext,
  code: string,
  message: string,
  detail?: unknown
): Promise<never> {
  await stopPreview(input.ctx, input.state);
  return opFail(code, message, detail);
}

async function projectTestFiles(input: OpContext): Promise<string[]> {
  const found: string[] = [];
  const walk = async (rel: string): Promise<void> => {
    let listing: { entries: { name: string; kind: string }[] };
    try {
      listing = await input.ctx.rpc.call(RPC.fs.list, {
        ref: { root: "project", projectId: input.ctx.project.id, path: rel }
      });
    } catch {
      return;
    }
    for (const entry of listing.entries) {
      if (entry.kind === "dir") {
        if (["node_modules", ".gamemagic", "dist"].includes(entry.name)) {
          continue;
        }
        await walk(rel && rel !== "." ? `${rel}/${entry.name}` : entry.name);
      } else {
        const path = rel && rel !== "." ? `${rel}/${entry.name}` : entry.name;
        if (isTestPath(path)) {
          found.push(path);
        }
      }
    }
  };
  await walk(".");
  return found;
}

interface TestAuditFailure {
  code: string;
  message: string;
  detail?: unknown;
}

interface TestAuditResult {
  failure?: TestAuditFailure;
  sourceChanged: string[];
  testsChanged: string[];
  /** false means there was a behaviour change but no test could verify it. */
  testVerified: boolean;
}

async function testAudit(
  input: OpContext,
  runId: string,
  diff: WorkDiffResult
): Promise<TestAuditResult> {
  const sourceChanged = diff.files.filter((file) => !isTestPath(file.path));
  const testChanged = diff.files.filter((file) => isTestPath(file.path));
  const paths = {
    sourceChanged: sourceChanged.map((file) => file.path),
    testsChanged: testChanged.map((file) => file.path)
  };

  if (sourceChanged.length === 0) {
    return { ...paths, testVerified: true };
  }

  const proposal = asRecord(input.state.proposal);
  // Fail closed when the proposal gave us nothing concrete to match against:
  // "could not find a marker" must never mean "skip the check".
  const unverifiable = unverifiableMarker(proposal);
  if (unverifiable) {
    return { ...paths, testVerified: false, failure: unverifiable };
  }
  const markers = targetMarkers(proposal);
  if (markers.length === 0) {
    return {
      ...paths,
      testVerified: false,
      failure: {
        code: "E_REVIEW_UNVERIFIABLE",
        message: "改动提案没有可用于验证的目标，测试无法校验",
        detail: { proposal }
      }
    };
  }

  const existingTests = await projectTestFiles(input);
  if (testChanged.length === 0) {
    if (existingTests.length > 0) {
      return {
        ...paths,
        testVerified: false,
        failure: {
          code: "E_REVIEW_TEST_MISSING",
          message: "测试没有验证你真正想要的",
          detail: { existingTests }
        }
      };
    }
    // Nothing to verify against and nothing changed. Do not pretend this was
    // verified: let the apply through but record the gap explicitly.
    return { ...paths, testVerified: false };
  }

  const changedContents: string[] = [];
  for (const file of testChanged) {
    if (file.status === "deleted") {
      return {
        ...paths,
        testVerified: false,
        failure: {
          code: "E_REVIEW_TEST_WEAKENED",
          message: "测试被删除",
          detail: { path: file.path }
        }
      };
    }
    const read = await input.ctx.rpc.call<{ content: string }>(RPC.fs.read, {
      ref: {
        root: "work",
        projectId: input.ctx.project.id,
        runId,
        path: file.path
      }
    });
    if (WEAKENED.some((pattern) => pattern.test(read.content))) {
      return {
        ...paths,
        testVerified: false,
        failure: {
          code: "E_REVIEW_TEST_WEAKENED",
          message: "测试被弱化（假绿/弱断言）",
          detail: { path: file.path }
        }
      };
    }
    changedContents.push(read.content);
  }
  const missing = markers.filter(
    (marker) => !changedContents.some((content) => content.includes(marker))
  );
  if (missing.length > 0) {
    return {
      ...paths,
      testVerified: false,
      failure: {
        code: "E_REVIEW_TEST_MISSING",
        message: "测试没有验证你真正想要的",
        detail: { expectedMarkers: markers, missingMarkers: missing }
      }
    };
  }

  return { ...paths, testVerified: true };
}

/**
 * User-side review of the change itself:
 * A1 intent matches, A2 nothing outside the target moved, A3 reversible,
 * A4 the tests that belong to the change still assert the target behaviour.
 */
const reviewAdapt: OpHandler = async (input): Promise<OpResult> => {
  const proposal = asRecord(input.state.proposal);
  const target = asRecord(proposal.target);
  const targetFile = stringValue(target.file) ?? "index.html";
  const projectId = input.ctx.project.id;

  const baselineHtml = await readProject(input.ctx, projectId, targetFile);
  const workHtml = await candidateHtml(input);
  const expectedHtml = applyProposalToHtmlText(baselineHtml, proposal);
  if (!expectedHtml) {
    return reviewFail(input, "E_REVIEW_INTENT_MISMATCH", "无法生成目标改动");
  }

  const expectedText = renderVisibleText(expectedHtml);
  const candidateText = renderVisibleText(workHtml);

  // A1: what the rendered page shows must be the same change the user asked for.
  // The requested text must be inside the newly added node, not merely somewhere
  // on the page (the page's existing text may contain the same substring).
  let intentOk = true;
  if (target.op === "append") {
    const intent = evaluateAppendIntent(workHtml, baselineHtml, proposal);
    if (intent.unverifiable) {
      return reviewFail(input, "E_REVIEW_UNVERIFIABLE", intent.message ?? "无法验证目标节点", intent.detail);
    }
    intentOk = intent.ok;
  } else if (target.op === "remove") {
    intentOk = !workHtml.includes('data-gm-ai="added"');
  } else {
    intentOk = false;
  }
  if (!intentOk) {
    return reviewFail(input, "E_REVIEW_INTENT_MISMATCH", "改动与你的需求不一致", {
      expected: expectedText,
      actual: candidateText
    });
  }

  // A2: apart from the target element, the rendered page must be untouched.
  if (candidateText !== expectedText) {
    return reviewFail(input, "E_REVIEW_OUT_OF_SCOPE", "这个改动动了别的东西", {
      expected: expectedText,
      actual: candidateText
    });
  }

  // A3: the real project must be undoable and free of placeholder residue.
  let checkpoints: unknown = [];
  try {
    checkpoints = await input.ctx.rpc.call(RPC.state.checkpoints, { projectId });
  } catch {
    checkpoints = [];
  }
  if (!Array.isArray(checkpoints) || checkpoints.length === 0) {
    return reviewFail(input, "E_REVIEW_NOT_REVERSIBLE", "项目没有可撤销的基线");
  }
  if (PLACEHOLDER.test(baselineHtml) || PLACEHOLDER.test(workHtml)) {
    return reviewFail(input, "E_REVIEW_NOT_REVERSIBLE", "改动前或改动后残留占位符", {
      baseline: PLACEHOLDER.test(baselineHtml),
      candidate: PLACEHOLDER.test(workHtml)
    });
  }

  // A4: the tests belonging to this change must still verify the target.
  const runId = stringValue(input.state.runId);
  if (!runId) {
    return reviewFail(input, "E_REVIEW_TEST_MISSING", "没有可审核的改动副本");
  }
  const diff =
    (input.state.diff as WorkDiffResult | undefined) ??
    (await input.ctx.rpc.call<WorkDiffResult>(RPC.work.diff, {
      projectId,
      runId
    }));
  const audit = await testAudit(input, runId, diff);
  if (audit.failure) {
    return reviewFail(
      input,
      audit.failure.code,
      audit.failure.message,
      audit.failure.detail
    );
  }

  input.state.testVerified = audit.testVerified;
  input.state.reviewAdapt = {
    ok: true,
    expectedText,
    candidateText,
    testVerified: audit.testVerified
  };
  return {
    detail: { a1: true, a2: true, a3: true, a4: audit.testVerified, testVerified: audit.testVerified },
    ...(audit.testVerified ? {} : { warning: "本次改动没有测试可验证（testVerified:false）" })
  };
};

/**
 * A4: review the tests that belong to the change. A behaviour change with no
 * matching test update, or a weakened test, blocks the apply.
 */
const reviewCode: OpHandler = async (input): Promise<OpResult> => {
  const runId = stringValue(input.state.runId);
  if (!runId) {
    return reviewFail(input, "E_REVIEW_REGRESS_FAILED", "没有可审核的改动副本");
  }
  const diff =
    (input.state.diff as WorkDiffResult | undefined) ??
    (await input.ctx.rpc.call<WorkDiffResult>(RPC.work.diff, {
      projectId: input.ctx.project.id,
      runId
    }));

  const audit = await testAudit(input, runId, diff);
  if (audit.failure) {
    return reviewFail(
      input,
      audit.failure.code,
      audit.failure.message,
      audit.failure.detail
    );
  }

  input.state.testVerified = audit.testVerified;
  input.state.reviewCode = {
    ok: true,
    sourceChanged: audit.sourceChanged,
    testsChanged: audit.testsChanged,
    testVerified: audit.testVerified
  };
  return {
    detail: {
      sourceChanged: audit.sourceChanged,
      testsChanged: audit.testsChanged,
      testVerified: audit.testVerified
    },
    ...(audit.testVerified ? {} : { warning: "本次改动没有测试可验证（testVerified:false）" })
  };
};

/**
 * Final regression: re-check the rendered product, then apply through the
 * seven-gate cage. A failure here leaves the real project untouched.
 */
async function applyThroughCage(
  input: OpContext,
  runId: string,
  diff: WorkDiffResult
): Promise<WorkCageApplyResult> {
  const projectId = input.ctx.project.id;
  const files: Patch["files"] = [];
  for (const file of diff.files) {
    if (file.status === "deleted") {
      files.push({ path: file.path, delete: true });
      continue;
    }
    const read = await input.ctx.rpc.call<{ content: string }>(RPC.fs.read, {
      ref: { root: "work", projectId, runId, path: file.path }
    });
    files.push({ path: file.path, content: read.content });
  }
  // A caller (e.g. the production apply path) may declare a narrower scope than
  // the full diff. When it does, gate #2 must still see every diff entry so an
  // out-of-scope change is blocked rather than silently applied.
  const declaredScope = Array.isArray(input.state.scope)
    ? (input.state.scope as string[])
    : undefined;
  const scope = declaredScope ?? diff.files.map((file) => file.path);
  const spec: CageSpec = {
    scope,
    mechanismPaths: [],
    dependenciesLocked: true,
    mustTouch: scope,
    runtime: { path: "index.html", selector: "body" }
  };
  const patch: Patch = { files, summary: `AI edit apply (${runId})` };
  return input.ctx.rpc.call<WorkCageApplyResult>(RPC.work.cageApply, {
    projectId,
    runId,
    spec,
    patch
  });
}

const reviewRegress: OpHandler = async (input): Promise<OpResult> => {
  await runProductAssertion(input);
  const runId = stringValue(input.state.runId);
  if (!runId) {
    return reviewFail(input, "E_REVIEW_REGRESS_FAILED", "没有可应用的改动副本");
  }
  const diff =
    (input.state.diff as WorkDiffResult | undefined) ??
    (await input.ctx.rpc.call<WorkDiffResult>(RPC.work.diff, {
      projectId: input.ctx.project.id,
      runId
    }));
  const result = await applyThroughCage(input, runId, diff);
  // Surface the seven-gate result whether it passed or not, so a successful
  // apply can report exactly which checks ran.
  input.state.checks = result.checks;
  if (!result.ok) {
    return reviewFail(input, "E_REVIEW_REGRESS_FAILED", "复审回归未通过", {
      blockedAt: result.blockedAt,
      checks: result.checks
    });
  }
  input.state.applied = {
    checkpointSeq: result.apply?.checkpointSeq,
    files: result.apply?.applied.map((file) => file.path) ?? []
  };
  return {
    detail: {
      checkpointSeq: result.apply?.checkpointSeq,
      files: result.apply?.applied.map((file) => file.path) ?? []
    }
  };
};

export const reviewOps: Record<string, OpHandler> = {
  "review.adapt": reviewAdapt,
  "review.code": reviewCode,
  "review.regress": reviewRegress
};
