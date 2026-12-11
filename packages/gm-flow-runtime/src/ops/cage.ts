import type { WorkDiffResult } from "gm-protocol";
import { RPC } from "gm-protocol";
import type { OpContext, OpHandler, OpResult } from "../executor";
import { asRecord, opFail, stringValue } from "./util";

async function diffOf(input: OpContext): Promise<WorkDiffResult> {
  const stored = input.state.diff as WorkDiffResult | undefined;
  if (stored) {
    return stored;
  }
  const runId = stringValue(input.state.runId);
  if (!runId) {
    opFail("E_CAGE_BLOCKED", "没有可检查的改动副本");
  }
  return input.ctx.rpc.call<WorkDiffResult>(RPC.work.diff, {
    projectId: input.ctx.project.id,
    runId
  });
}

/**
 * Static half of the cage: reject deletions, binary patches, path escapes, and
 * any change outside the proposal's target file before anything is previewed.
 */
const cageStatic: OpHandler = async (input): Promise<OpResult> => {
  const diff = await diffOf(input);
  const proposal = asRecord(input.state.proposal);
  const target = asRecord(proposal.target);
  const targetFile = stringValue(target.file);
  const problems: string[] = [];

  for (const file of diff.files) {
    if (file.binary) {
      problems.push(`二进制改动: ${file.path}`);
    }
    if (file.status === "deleted") {
      problems.push(`删除文件: ${file.path}`);
    }
    if (file.path.includes("..") || /^[a-zA-Z]:/.test(file.path) || file.path.startsWith("/")) {
      problems.push(`越界路径: ${file.path}`);
    }
    if (targetFile && file.path !== targetFile) {
      problems.push(`改动不在目标文件内: ${file.path}`);
    }
  }

  if (problems.length > 0) {
    opFail("E_CAGE_BLOCKED", `静态检查未通过: ${problems.join("; ")}`, {
      problems
    });
  }

  input.state.cage = { checked: diff.files.length };
  return { detail: { checked: diff.files.length, targetFile } };
};

export const cageOps: Record<string, OpHandler> = {
  "cage.static": cageStatic
};
