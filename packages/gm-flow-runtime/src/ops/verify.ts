import type { OpHandler, OpResult } from "../executor";
import { opFail } from "./util";
import { runUrl } from "./proc";

function anyUrl(state: Record<string, unknown>, input: Parameters<OpHandler>[0]): string | undefined {
  const run = runUrl(state, input);
  if (run) {
    return run;
  }
  const preview = state.preview as { url?: string } | undefined;
  return typeof preview?.url === "string" ? preview.url : undefined;
}

const smoke: OpHandler = async (input): Promise<OpResult> => {
  const url = anyUrl(input.state, input);
  if (!url) {
    opFail("E_SMOKE_FAILED", "没有可冒烟的地址");
  }
  let res: Response;
  try {
    res = await fetch(url);
  } catch (err) {
    opFail("E_SMOKE_FAILED", err instanceof Error ? err.message : String(err));
  }
  const body = await res.text();
  if (!res.ok || body.trim().length === 0) {
    opFail("E_SMOKE_FAILED", `冒烟失败: ${res.status}`, { url, status: res.status });
  }
  return { detail: { ok: true, url, status: res.status, bytes: body.length } };
};

export const verifyOps: Record<string, OpHandler> = {
  "verify.smoke": smoke
};
