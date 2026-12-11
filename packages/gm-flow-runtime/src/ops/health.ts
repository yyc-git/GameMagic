import type { OpHandler, OpResult } from "../executor";
import { opFail } from "./util";
import { runUrl } from "./proc";

function previewUrl(state: Record<string, unknown>): string | undefined {
  const preview = state.preview as { url?: string } | undefined;
  return typeof preview?.url === "string" ? preview.url : undefined;
}

const check: OpHandler = async (input): Promise<OpResult> => {
  const url = runUrl(input.state, input) ?? previewUrl(input.state);
  if (!url) {
    opFail("E_NOT_READY", "没有可检查的地址");
  }
  const timeout = typeof input.step.timeoutMs === "number" ? input.step.timeoutMs : 10000;
  const attempts = Math.max(1, Math.floor(timeout / 100));
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        return { detail: { ok: true, url, status: res.status, attempts: i + 1 } };
      }
    } catch {
      // retry
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  opFail("E_NOT_READY", `健康检查失败: ${url}`, { url, timeoutMs: timeout });
};

const healthOps: Record<string, OpHandler> = {
  "health.check": check
};

export { healthOps };
export { previewUrl };
