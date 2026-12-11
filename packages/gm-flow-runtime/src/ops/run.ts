import type { OpHandler, OpResult } from "../executor";
import { opFail } from "./util";
import { runUrl } from "./proc";

const report: OpHandler = (input): OpResult => {
  const url = runUrl(input.state, input);
  if (!url) {
    opFail("E_NOT_READY", "没有可返回的 URL");
  }
  const run = input.state.run as { pid?: number; jobId?: string } | undefined;
  input.state.reported = { url, pid: run?.pid, jobId: run?.jobId };
  return { detail: { url, pid: run?.pid, jobId: run?.jobId } };
};

export const runOps: Record<string, OpHandler> = {
  "run.report": report
};
