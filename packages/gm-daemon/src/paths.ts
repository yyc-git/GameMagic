import * as fs from "node:fs";
import * as path from "node:path";
import type { PathRef } from "gm-protocol";
import { projectsRoot, templateDir, workRoot } from "./config";
import { resolveAssetBase } from "./platform-registry";

import { fail } from "./errors";

export function assertProjectId(projectId: string): string {
  if (
    typeof projectId !== "string" ||
    !projectId ||
    /[\u0000-\u001f]/.test(projectId) ||
    projectId.includes("..") ||
    /[/\\:]/.test(projectId)
  ) {
    fail("E_FS_ESCAPE", "非法项目 id");
  }
  const base = path.resolve(projectsRoot());
  const resolved = path.resolve(base, projectId);
  const rel = path.relative(base, resolved);
  if (rel === "" || rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) {
    fail("E_FS_ESCAPE", "非法项目 id");
  }
  return resolved;
}

export function projectDir(projectId: string): string {
  return assertProjectId(projectId);
}

function within(base: string, target: string): boolean {
  const rel = path.relative(base, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel));
}

function realpathSafe(target: string): string {
  try {
    return fs.realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}

function realpathOfNearest(target: string): string {
  let current = target;
  const suffix: string[] = [];
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    suffix.unshift(path.basename(current));
    current = parent;
  }
  let real = realpathSafe(current);
  for (const part of suffix) {
    real = path.join(real, part);
  }
  return real;
}

export function assertWithin(root: string, relPath: string): string {
  if (typeof relPath !== "string" || relPath.includes("\0")) {
    fail("E_FS_ESCAPE", "非法路径");
  }
  if (
    path.isAbsolute(relPath) ||
    /^[a-zA-Z]:/.test(relPath) ||
    /^[\\/]{2}/.test(relPath) ||
    relPath.includes(":")
  ) {
    fail("E_FS_ESCAPE", "拒绝绝对路径/盘符/UNC");
  }
  const segments = relPath.replace(/\\/g, "/").split("/");
  if (segments.some((segment) => segment === "..")) {
    fail("E_FS_ESCAPE", "拒绝路径穿越");
  }
  const resolved = path.resolve(root, relPath);
  if (!within(path.resolve(root), resolved)) {
    fail("E_FS_ESCAPE", "路径越界");
  }
  const realRoot = realpathSafe(root);
  const real = realpathOfNearest(resolved);
  if (!within(realRoot, real)) {
    fail("E_FS_ESCAPE", "符号链接越界");
  }
  return resolved;
}

export function assertRunId(runId: string): string {
  if (typeof runId !== "string" || !/^[A-Za-z0-9._-]+$/.test(runId) || runId === "..") {
    fail("E_FS_ESCAPE", "非法 runId");
  }
  return runId;
}

export function resolveRef(ref: PathRef, opts: { write?: boolean } = {}): string {
  if (!ref || typeof ref !== "object") {
    fail("E_BAD_REQUEST", "缺少 ref");
  }
  const rel = typeof ref.path === "string" ? ref.path : ".";
  if (ref.root === "project") {
    return assertWithin(projectDir(ref.projectId ?? ""), rel);
  }
  if (ref.root === "template") {
    if (opts.write) {
      fail("E_FORBIDDEN", "template 根只读");
    }
    return assertWithin(templateDir(), rel);
  }
  if (ref.root === "asset") {
    if (opts.write) {
      fail("E_FORBIDDEN", "asset 根只读");
    }
    const assetId = typeof ref.assetId === "string" ? ref.assetId : "";
    if (!assetId) {
      fail("E_BAD_REQUEST", "缺少 assetId");
    }
    const base = resolveAssetBase(assetId);
    if (!base) {
      fail("E_NOT_FOUND", `资产不存在: ${assetId}`);
    }
    return assertWithin(base, rel);
  }
  if (ref.root === "work") {
    const base = workRoot(ref.projectId ?? "");
    if (ref.runId) {
      return assertWithin(path.join(base, assertRunId(ref.runId)), rel);
    }
    return assertWithin(base, rel);
  }
  if (ref.root === "projects") {
    if (opts.write) {
      fail("E_FORBIDDEN", "projects 根只读");
    }
    return assertWithin(projectsRoot(), rel);
  }
  fail("E_BAD_REQUEST", "未知 ref.root");
}
