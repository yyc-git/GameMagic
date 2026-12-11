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

interface ElementMatch {
  tag: string;
  inner: string;
}

interface ParsedSelector {
  tag?: string;
  attr?: string;
  value?: string;
}

const VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr"
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseAttributes(raw: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const pattern = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(raw)) !== null) {
    const value = match[2] ?? match[3] ?? match[4] ?? "";
    attrs.set(match[1].toLowerCase(), value);
  }
  return attrs;
}

function parseSelector(selector: string): ParsedSelector | null {
  const trimmed = selector.trim();
  if (!trimmed) {
    return null;
  }
  const attrOnly =
    /^\[\s*([A-Za-z_][\w:.-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\]]+)))?\s*\]$/.exec(
      trimmed
    );
  if (attrOnly) {
    return {
      attr: attrOnly[1].toLowerCase(),
      value: attrOnly[2] ?? attrOnly[3] ?? attrOnly[4]?.trim()
    };
  }
  const tagAttr =
    /^([A-Za-z][\w:.-]*)\s*\[\s*([A-Za-z_][\w:.-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\]]+)))?\s*\]$/.exec(
      trimmed
    );
  if (tagAttr) {
    return {
      tag: tagAttr[1].toLowerCase(),
      attr: tagAttr[2].toLowerCase(),
      value: tagAttr[3] ?? tagAttr[4] ?? tagAttr[5]?.trim()
    };
  }
  const tagOnly = /^([A-Za-z][\w:.-]*)$/.exec(trimmed);
  return tagOnly ? { tag: tagOnly[1].toLowerCase() } : null;
}

/** Minimal, dependency-free tag/attribute node finder for the fixed targets. */
function findElements(html: string, selector: ParsedSelector): ElementMatch[] {
  const matches: ElementMatch[] = [];
  const openPattern = /<([A-Za-z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let open: RegExpExecArray | null;
  while ((open = openPattern.exec(html)) !== null) {
    const tag = open[1].toLowerCase();
    if (selector.tag && selector.tag !== tag) {
      continue;
    }
    const attrs = parseAttributes(open[2]);
    if (selector.attr) {
      if (!attrs.has(selector.attr)) {
        continue;
      }
      if (selector.value !== undefined && attrs.get(selector.attr) !== selector.value) {
        continue;
      }
    }
    const openEnd = open.index + open[0].length;
    if (VOID_ELEMENTS.has(tag) || open[2].trim().endsWith("/")) {
      matches.push({ tag, inner: "" });
      continue;
    }
    const closePattern = new RegExp(
      `<(/?)${escapeRegExp(tag)}\\b(?:[^>"']|"[^"]*"|'[^']*')*>`,
      "gi"
    );
    closePattern.lastIndex = openEnd;
    let depth = 1;
    let closeStart = html.length;
    let closeEnd = html.length;
    let scan: RegExpExecArray | null;
    while ((scan = closePattern.exec(html)) !== null) {
      if (scan[1] === "/") {
        depth -= 1;
        if (depth === 0) {
          closeStart = scan.index;
          closeEnd = scan.index + scan[0].length;
          break;
        }
      } else {
        depth += 1;
      }
    }
    matches.push({ tag, inner: html.slice(openEnd, closeStart) });
    openPattern.lastIndex = closeEnd;
  }
  return matches;
}

function selectorNodeTexts(html: string, selector: string): string[] | null {
  const parsed = parseSelector(selector);
  if (!parsed) {
    return null;
  }
  return findElements(html, parsed).map((element) => renderVisibleText(element.inner));
}

/**
 * The appended node is the fragment inserted by the proposal. For an append the
 * container selector alone is not enough (existing page text may contain the
 * target as a substring), so prefer the marker attribute carried by the patch.
 */
function appendNodeSelector(proposal: Record<string, unknown>): string | undefined {
  const target = asRecord(proposal.target);
  const preview = stringValue(proposal.preview) ?? "";
  const marker = /\b(data-gm-[a-z0-9-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(preview);
  if (marker) {
    const value = marker[2] ?? marker[3] ?? "";
    return `[${marker[1]}="${value}"]`;
  }
  const selector = stringValue(target.selector)?.trim();
  return selector && parseSelector(selector)?.attr ? selector : undefined;
}

export interface AppendIntentCheck {
  ok: boolean;
  unverifiable?: boolean;
  message?: string;
  detail?: unknown;
}

/**
 * A1 for append: the target text must be inside the newly inserted node, and
 * no baseline node may already carry it. Scoping to the target node (instead of
 * the whole page text) stops target/requirement substring overlap from being
 * misread as "already present" or "already added".
 */
export function evaluateAppendIntent(
  candidateHtml: string,
  baselineHtml: string,
  proposal: Record<string, unknown>
): AppendIntentCheck {
  const params = asRecord(proposal.params);
  const expected = String(params.text ?? "").trim();
  if (!expected) {
    return {
      ok: false,
      unverifiable: true,
      message: "改动提案缺少目标文字，无法验证",
      detail: { reason: "missing-text" }
    };
  }
  const selector = appendNodeSelector(proposal);
  if (!selector) {
    return {
      ok: false,
      unverifiable: true,
      message: "改动提案缺少可定位的目标节点，无法验证",
      detail: { reason: "missing-selector", proposal }
    };
  }
  const candidateTexts = selectorNodeTexts(candidateHtml, selector);
  const baselineTexts = selectorNodeTexts(baselineHtml, selector);
  if (candidateTexts === null || baselineTexts === null) {
    return {
      ok: false,
      unverifiable: true,
      message: `目标节点选择器无法解析: ${selector}`,
      detail: { reason: "bad-selector", selector }
    };
  }
  const present = candidateTexts.some((text) => text.includes(expected));
  const alreadyThere = baselineTexts.some((text) => text.includes(expected));
  return {
    ok: present && !alreadyThere,
    detail: { selector, expected, candidateTexts, baselineTexts }
  };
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
  const baselineHtml = await readProject(input.ctx, input.ctx.project.id, targetFile);

  let matched = true;
  let expected = "";
  if (target.op === "append") {
    expected = String(params.text ?? "").trim();
    const intent = evaluateAppendIntent(html, baselineHtml, proposal);
    if (intent.unverifiable) {
      opFail("E_REVIEW_UNVERIFIABLE", intent.message ?? "无法验证目标节点", intent.detail);
    }
    matched = intent.ok;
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
