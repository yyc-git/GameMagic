export interface CapabilityParamSpec {
  type: "string";
  required?: boolean;
  maxLength?: number;
}

export interface CapabilityTarget {
  file: string;
  selector: string;
  op: "append" | "remove";
}

export interface CapabilityRule {
  id: string;
  name?: string;
  keywords: string[];
  params: Record<string, CapabilityParamSpec>;
  target: CapabilityTarget;
  patchTemplate?: string;
}

export interface CapabilityRules {
  capabilities: CapabilityRule[];
  unmatchedHint: string;
}

export interface CapabilityMatch {
  capabilityId: string;
  params: Record<string, string>;
}

export type CapabilityErrorCode =
  | "E_CAPABILITY_UNMATCHED"
  | "E_CAPABILITY_PARAM_MISSING"
  | "E_CAPABILITY_PARAM_INVALID"
  | "E_CAPABILITY_TARGET_MISSING";

export type MatchResult =
  | { ok: true; match: CapabilityMatch }
  | { ok: false; code: CapabilityErrorCode; hint: string };

export interface ActionProposal {
  capabilityId: string;
  name: string;
  params: Record<string, string>;
  target: CapabilityTarget;
  preview: string;
}

export const DEFAULT_CAPABILITY_RULES: CapabilityRules = {
  capabilities: [
    {
      id: "add-index-text",
      name: "在页面增加一段描述文字",
      keywords: ["增加", "添加", "加入", "写上", "加一段", "加一句", "描述", "文字", "一段话"],
      params: {
        text: { type: "string", required: true, maxLength: 200 }
      },
      target: { file: "index.html", selector: "main", op: "append" },
      patchTemplate: '<div class="gm-desc" data-gm-ai="added">{text}</div>'
    },
    {
      id: "remove-index-text",
      name: "删除页面中增加的描述文字",
      keywords: ["删除", "删掉", "移除", "去掉", "删"],
      params: {},
      target: { file: "index.html", selector: '[data-gm-ai="added"]', op: "remove" }
    }
  ],
  unmatchedHint: "当前只支持：①在页面增加一段描述文字 ②删除已增加的文字"
};

const QUOTE_PATTERNS = [/"([^"\r\n]+)"/, /“([^”\r\n]+)”/, /『([^』\r\n]+)』/];

const FILLER_PREFIXES = ["一段描述文字", "一段文字", "一段话", "一段", "一句", "页面", "里", "中", "的"];

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripLeadingNoise(value: string, keywords: string[]): string {
  let current = value.trim();
  const ordered = [...keywords].filter(Boolean).sort((a, b) => b.length - a.length);
  let changed = true;
  while (current && changed) {
    changed = false;
    const punct = current.match(/^[\s:：,，。.!！?？;；、\-—]+/);
    if (punct) {
      current = current.slice(punct[0].length);
      changed = true;
      continue;
    }
    const keyword = ordered.find((word) => current.startsWith(word));
    if (keyword) {
      current = current.slice(keyword.length);
      changed = true;
      continue;
    }
    const filler = FILLER_PREFIXES.find((word) => current.startsWith(word));
    if (filler) {
      current = current.slice(filler.length);
      changed = true;
    }
  }
  return current.replace(/[\s:：,，。.!！?？;；、\-—]+$/, "").trim();
}

function extractQuotedText(prompt: string): string | null {
  for (const pattern of QUOTE_PATTERNS) {
    const matched = prompt.match(pattern);
    if (matched) {
      const value = matched[1].trim();
      if (value) {
        return value;
      }
    }
  }
  return null;
}

function extractText(prompt: string, keyword: string, allKeywords: string[]): string | null {
  const quoted = extractQuotedText(prompt);
  if (quoted) {
    return quoted;
  }
  const index = prompt.indexOf(keyword);
  if (index < 0) {
    return null;
  }
  const remainder = prompt.slice(index + keyword.length);
  const cleaned = stripLeadingNoise(remainder, allKeywords);
  return cleaned || null;
}

interface KeywordHit {
  rule: CapabilityRule;
  keyword: string;
  index: number;
}

export function matchCapability(prompt: string, rules: CapabilityRules): MatchResult {
  const text = String(prompt ?? "");
  const allKeywords = rules.capabilities.flatMap((rule) => rule.keywords);
  let best: KeywordHit | null = null;

  for (const rule of rules.capabilities) {
    for (const keyword of rule.keywords) {
      const index = keyword ? text.indexOf(keyword) : -1;
      if (index < 0) {
        continue;
      }
      const hit: KeywordHit = { rule, keyword, index };
      if (
        !best ||
        keyword.length > best.keyword.length ||
        (keyword.length === best.keyword.length && index < best.index)
      ) {
        best = hit;
      }
    }
  }

  if (!best) {
    return { ok: false, code: "E_CAPABILITY_UNMATCHED", hint: rules.unmatchedHint };
  }

  const params: Record<string, string> = {};
  for (const [name, spec] of Object.entries(best.rule.params)) {
    if (spec.type !== "string") {
      continue;
    }
    if (name === "text") {
      const value = extractText(text, best.keyword, allKeywords);
      if (!value) {
        return {
          ok: false,
          code: "E_CAPABILITY_PARAM_MISSING",
          hint: "请说明要加什么文字"
        };
      }
      if (spec.maxLength && value.length > spec.maxLength) {
        return {
          ok: false,
          code: "E_CAPABILITY_PARAM_INVALID",
          hint: `文字不能超过 ${spec.maxLength} 个字符`
        };
      }
      params[name] = value;
      continue;
    }
    if (spec.required) {
      return {
        ok: false,
        code: "E_CAPABILITY_PARAM_MISSING",
        hint: `缺少参数：${name}`
      };
    }
  }

  return { ok: true, match: { capabilityId: best.rule.id, params } };
}

export function findCapability(
  rules: CapabilityRules,
  capabilityId: string
): CapabilityRule | null {
  return rules.capabilities.find((rule) => rule.id === capabilityId) ?? null;
}

export function buildProposal(
  match: CapabilityMatch,
  rules: CapabilityRules
): ActionProposal | null {
  const rule = findCapability(rules, match.capabilityId);
  if (!rule) {
    return null;
  }
  const text = match.params.text ?? "";
  let preview: string;
  if (rule.target.op === "append") {
    preview = (rule.patchTemplate ?? "{text}").split("{text}").join(escapeHtml(text));
  } else {
    preview = `移除所有 ${rule.target.selector} 节点`;
  }
  return {
    capabilityId: rule.id,
    name: rule.name ?? rule.id,
    params: match.params,
    target: rule.target,
    preview
  };
}

export type HtmlTransformResult =
  | { ok: true; html: string; changed: boolean }
  | { ok: false; code: CapabilityErrorCode; error: string };

function appendToMain(html: string, snippet: string): HtmlTransformResult {
  const index = html.lastIndexOf("</main>");
  if (index < 0) {
    return { ok: false, code: "E_CAPABILITY_TARGET_MISSING", error: "页面中找不到 <main> 容器" };
  }
  const lineStart = html.lastIndexOf("\n", index) + 1;
  const indent = (html.slice(lineStart, index).match(/^[ \t]*/)?.[0] ?? "") + "  ";
  const inserted = `${indent}${snippet}\n`;
  return {
    ok: true,
    html: html.slice(0, lineStart) + inserted + html.slice(lineStart),
    changed: true
  };
}

function removeMarkedNodes(html: string): HtmlTransformResult {
  const pattern =
    /\n?[ \t]*<([a-zA-Z][\w:-]*)\b[^>]*\bdata-gm-ai\s*=\s*["']added["'][^>]*>[\s\S]*?<\/\1>/g;
  let changed = false;
  const next = html.replace(pattern, () => {
    changed = true;
    return "";
  });
  return { ok: true, html: next, changed };
}

export function applyProposalToHtml(
  html: string,
  proposal: ActionProposal
): HtmlTransformResult {
  if (proposal.target.op === "append") {
    return appendToMain(html, proposal.preview);
  }
  if (proposal.target.op === "remove") {
    return removeMarkedNodes(html);
  }
  return { ok: false, code: "E_CAPABILITY_UNMATCHED", error: "不支持的操作" };
}
