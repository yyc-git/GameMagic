import type { WorkApplyResult } from "gm-protocol";

/**
 * platform.edit contract: the patch / cage shapes are edit-only. Kept in its
 * own package so the shared protocol never depends on edit semantics.
 */
/**
 * Patch is the only shape an agent may hand back to the platform. It is a set
 * of whole-file writes, never an opaque diff or a shell command.
 *
 * D38: the platform — not the model — owns this schema. A model that cannot
 * emit it gets one corrective retry with PATCH_EXAMPLE and is then rejected.
 */
export interface PatchFile {
  /** Path relative to the project root, always POSIX separators. */
  path: string;
  /** Full new content of the file. Absent for deletion entries. */
  content?: string;
  /**
   * Deletion entry (audit N1). A deletion must be declared inside the patch —
   * never inferred from the work-copy diff — so the seven gates see it and
   * `work.apply` can restrict writes to declared paths only.
   */
  delete?: boolean;
}

export interface Patch {
  files: PatchFile[];
  summary?: string;
}

export interface PatchValidation {
  ok: boolean;
  errors: string[];
}

export interface CageRuntimeSpec {
  /** Page to load in check #6 (relative to the project root). */
  path?: string;
  /** Selector that must exist after load (e.g. "#app"). */
  selector?: string;
}

export interface CageSpec {
  /** Files the task is allowed to touch. Anything outside is a scope escape. */
  scope: string[];
  /** Mechanism files that must never be edited (kernel / protocol / manifests). */
  mechanismPaths: string[];
  /** When true, the dependencies block is frozen, not merely append-only. */
  dependenciesLocked: boolean;
  /**
   * Optional declaration of files the patch MUST touch. Enforces the "少改"
   * half of check #2: a patch that misses a declared target is rejected too.
   */
  mustTouch?: string[];
  /** Optional runtime target for check #6. */
  runtime?: CageRuntimeSpec;
}

export type CageCheckId = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface CageCheck {
  id: CageCheckId;
  name: string;
  ok: boolean;
  detail: string;
  /**
   * True when the gate was intentionally not executed (e.g. the project has no
   * test script at all). A skipped gate does not block apply, but it must never
   * be reported as if the check actually ran (audit N6).
   */
  skipped?: boolean;
}

export const PATCH_EXAMPLE = JSON.stringify(
  {
    files: [
      {
        path: "index.html",
        content: "<!doctype html>\n<html><body><main id=\"app\">hello</main></body></html>\n"
      }
    ],
    summary: "把首页标题从 hello 改成 world"
  },
  null,
  2
);

const MAX_FILES = 200;
const MAX_CONTENT_BYTES = 5 * 1024 * 1024;

function isRelativeSafe(value: string): boolean {
  if (!value || value.includes("\0")) {
    return false;
  }
  const normalized = value.replace(/\\/g, "/");
  if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) {
    return false;
  }
  return !normalized.split("/").some((segment) => segment === "..");
}

/**
 * Pure structural validation of an untrusted agent payload. No filesystem
 * access: this is the machine gate that catches malformed model output.
 */
export function validatePatch(value: unknown): PatchValidation {
  const errors: string[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, errors: ["patch 必须是对象"] };
  }
  const patch = value as { files?: unknown; summary?: unknown };
  if (!Array.isArray(patch.files)) {
    return { ok: false, errors: ["patch.files 必须是数组"] };
  }
  if (patch.files.length === 0) {
    errors.push("patch.files 不能为空");
  }
  if (patch.files.length > MAX_FILES) {
    errors.push(`patch.files 超过上限 ${MAX_FILES}`);
  }
  if (patch.summary !== undefined && typeof patch.summary !== "string") {
    errors.push("patch.summary 必须是字符串");
  }
  const seen = new Set<string>();
  let total = 0;
  patch.files.forEach((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      errors.push(`files[${index}] 必须是对象`);
      return;
    }
    const file = entry as { path?: unknown; content?: unknown; delete?: unknown };
    if (typeof file.path !== "string" || !file.path.trim()) {
      errors.push(`files[${index}].path 必须是非空字符串`);
    } else if (!isRelativeSafe(file.path)) {
      errors.push(`files[${index}].path 不是安全的相对路径: ${file.path}`);
    } else {
      const normalized = file.path.replace(/\\/g, "/");
      if (seen.has(normalized)) {
        errors.push(`files[${index}].path 重复: ${normalized}`);
      }
      seen.add(normalized);
    }
    if (file.delete !== undefined && typeof file.delete !== "boolean") {
      errors.push(`files[${index}].delete 必须是布尔值`);
    }
    const isDelete = file.delete === true;
    if (!isDelete && typeof file.content !== "string") {
      errors.push(`files[${index}].content 必须是字符串（删除条目请用 delete:true）`);
    } else if (!isDelete) {
      total += Buffer.byteLength(file.content as string, "utf8");
    }
  });
  if (total > MAX_CONTENT_BYTES) {
    errors.push(`patch 内容超过上限 ${MAX_CONTENT_BYTES} 字节`);
  }
  return { ok: errors.length === 0, errors };
}

export function isPatch(value: unknown): value is Patch {
  return validatePatch(value).ok;
}

/**
 * `work.cageApply` is the RPC the seven-gate cage is reached through. Its
 * params/result are edit-only (they carry a `CageSpec` + `Patch`), so they live
 * with the edit contract rather than the shared RPC primitives.
 */
export interface WorkCageApplyParams {
  projectId: string;
  runId: string;
  spec: CageSpec;
  patch: Patch;
}

export interface WorkCageApplyResult {
  checks: CageCheck[];
  ok: boolean;
  blockedAt: number | null;
  apply?: WorkApplyResult;
}
