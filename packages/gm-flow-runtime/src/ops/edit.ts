import type { PathRef, WorkDiffResult } from "gm-protocol";
import { RPC } from "gm-protocol";
import type { OpContext, OpHandler, OpResult } from "../executor";
import {
  applyProposalToHtml,
  buildProposal,
  matchCapability,
  proposalErrorMessage,
  type ActionProposal,
  type CapabilityErrorCode,
  type CapabilityMatch,
  type CapabilityRules
} from "./capability";
import { asRecord, opFail, stringValue } from "./util";

/**
 * Capability rules are module data, not runtime knowledge. A definition injects
 * them through the step params (the edit kind contract's `src/module.json`).
 */
function rulesOf(input: OpContext): CapabilityRules {
  const rules = asRecord(input.params.rules) as unknown as CapabilityRules;
  if (!rules || !Array.isArray(rules.capabilities)) {
    opFail("E_INVALID_MODULE", "能力匹配步骤缺少 rules 定义");
  }
  return rules;
}

function promptOf(input: OpContext): string {
  return (
    stringValue(input.invocation.prompt) ??
    stringValue(input.ctx.project.requirement) ??
    ""
  );
}

function proposalOf(input: OpContext): ActionProposal {
  const proposal = input.state.proposal;
  if (!proposal) {
    opFail("E_EDIT_PATCH_FAILED", "没有已匹配的改动提案");
  }
  return proposal as ActionProposal;
}

const match: OpHandler = (input): OpResult => {
  const prompt = promptOf(input);
  if (!prompt.trim()) {
    opFail("E_BAD_PARAMS", "缺少改进要求", { path: "prompt" });
  }
  const rules = rulesOf(input);
  const matched = matchCapability(prompt, rules);
  if (!matched.ok) {
    const failure = matched as unknown as { code: CapabilityErrorCode; hint: string };
    opFail(
      failure.code,
      proposalErrorMessage(failure.code, failure.hint),
      { hint: failure.hint }
    );
  }
  const proposal = buildProposal(
    (matched as unknown as { match: CapabilityMatch }).match,
    rules
  );
  if (!proposal) {
    opFail(
      "E_CAPABILITY_UNMATCHED",
      proposalErrorMessage("E_CAPABILITY_UNMATCHED", rules.unmatchedHint),
      { hint: rules.unmatchedHint }
    );
  }
  input.state.proposal = proposal;
  return { detail: { capabilityId: proposal.capabilityId, target: proposal.target } };
};

async function discard(ctx: OpContext["ctx"], projectId: string, runId: string): Promise<void> {
  try {
    await ctx.rpc.call(RPC.work.discard, { projectId, runId });
  } catch {
    // Missing copy is already the desired end state.
  }
}

const generatePatch: OpHandler = async (input): Promise<OpResult> => {
  const proposal = proposalOf(input);
  const projectId = input.ctx.project.id;
  const created = await input.ctx.rpc.call<{ runId: string }>(RPC.work.create, { projectId });
  const runId = created.runId;
  input.state.runId = runId;

  const targetFile = proposal.target.file;
  try {
    const read = await input.ctx.rpc.call<{ content: string }>(RPC.fs.read, {
      ref: { root: "work", projectId, runId, path: targetFile } as PathRef
    });
    const transformed = applyProposalToHtml(read.content, proposal);
    if (!transformed.ok) {
      await discard(input.ctx, projectId, runId);
      const failure = transformed as unknown as { code: string; error: string };
      opFail(failure.code, failure.error);
    }
    await input.ctx.rpc.call(RPC.fs.write, {
      ref: { root: "work", projectId, runId, path: targetFile } as PathRef,
      content: (transformed as unknown as { html: string }).html
    });
    const diff = await input.ctx.rpc.call<WorkDiffResult>(RPC.work.diff, { projectId, runId });
    if (!diff.files.length) {
      await discard(input.ctx, projectId, runId);
      // "Nothing to delete" is a user-visible no-op, not a hard failure.
      opFail("no_changes", "没有可应用的改动", {
        hint: "页面中没有可删除的目标文字"
      });
    }
    input.state.diff = diff;
    await input.ctx.append("ai.patch.ready", {
      runId,
      files: diff.files.map((file) => file.path)
    });
    return { detail: { runId, files: diff.files.map((file) => file.path) } };
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code !== "E_EDIT_PATCH_FAILED" && code !== "no_changes") {
      await discard(input.ctx, projectId, runId);
    }
    throw err;
  }
};

export const editOps: Record<string, OpHandler> = {
  "edit.matchCapability": match,
  "edit.generatePatch": generatePatch
};

export function stateProposal(input: OpContext): Record<string, unknown> {
  return asRecord(proposalOf(input));
}
