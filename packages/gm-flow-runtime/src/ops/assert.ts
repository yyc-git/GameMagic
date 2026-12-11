import type { PathRef } from "gm-protocol";
import { RPC } from "gm-protocol";
import { applyProposalToHtml } from "./capability";
import type { OpContext, OpHandler, OpResult } from "../executor";
import { asRecord, opFail, stringValue } from "./util";
import { previewUrl } from "./preview";

export function renderVisibleText(html: string): string {
  return String(html)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function applyProposalToHtmlText(
  baselineHtml: string,
  proposal: Record<string, unknown>
): string | undefined {
  const result = applyProposalToHtml(
    baselineHtml,
    proposal as unknown as Parameters<typeof applyProposalToHtml>[1]
  );
  return result.ok ? result.html : undefined;
}

async function readProject(ctx: OpContext["ctx"], projectId: string, rel: string): Promise<string> {
  const ref: PathRef = { root: "project", projectId, path: rel };
  const read = await ctx.rpc.call<{ content: string }>(RPC.fs.read, { ref });
  return read.content;
}

export async function candidateHtml(input: OpContext): Promise<string> {
  const runId = stringValue(input.state.runId);
  if (!runId) {
    opFail("E_ASSERT_PRODUCT_FAILED", "没有可断言的改动副本");
  }
  const read = await input.ctx.rpc.call<{ content: string }>(RPC.fs.read, {
    ref: { root: "work", projectId: input.ctx.project.id, runId, path: "index.html" }
  });
  return read.content;
}

export async function runProductAssertion(input: OpContext): Promise<OpResult> {
  const url = previewUrl(input.state);
  if (!url) {
    opFail("E_ASSERT_PRODUCT_FAILED", "没有正在运行的预览");
  }
  const response = await fetch(url);
  if (!response.ok) {
    opFail("E_ASSERT_PRODUCT_FAILED", `预览返回 ${response.status}`);
  }
  const html = await response.text();
  const text = renderVisibleText(html);
  const proposal = asRecord(input.state.proposal);
  const target = asRecord(proposal.target);
  const params = asRecord(proposal.params);
  const targetFile = stringValue(target.file) ?? "index.html";
  const baselineText = renderVisibleText(
    await readProject(input.ctx, input.ctx.project.id, targetFile)
  );

  let matched = true;
  let expected = "";
  if (target.op === "append") {
    expected = String(params.text ?? "");
    matched =
      expected.length > 0 &&
      text.includes(expected) &&
      !baselineText.includes(expected);
  } else if (target.op === "remove") {
    matched = !html.includes('data-gm-ai="added"');
  } else {
    matched = false;
  }

  if (!matched) {
    opFail("E_ASSERT_PRODUCT_FAILED", "渲染后的页面没有呈现目标改动", {
      expected,
      text
    });
  }

  input.state.rendered = { url, html, text };
  return { detail: { matched: true, url, text } };
}

const assertProduct: OpHandler = (input) => runProductAssertion(input);

export { readProject };

export const assertOps: Record<string, OpHandler> = {
  "assert.product": assertProduct
};
