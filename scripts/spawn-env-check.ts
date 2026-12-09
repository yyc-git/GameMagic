import * as fs from "node:fs";
import * as path from "node:path";

/**
 * N2 gate: every child-process spawn site in the daemon must pass a filtered
 * environment (`sanitizeChildEnv`) and/or the fail-closed `assertSpawnEnv`.
 * This turns "someone added a bare spawn" into a red build instead of a silent
 * credential leak. It scans the v0.2 daemon sources as well as the v0.1 legacy
 * flows, because both can spawn processes.
 */

const repoRoot = path.resolve(__dirname, "..");
const SCAN_DIRS = [
  path.join(repoRoot, "packages", "gm-daemon", "src"),
  path.join(repoRoot, "packages", "gm-daemon", "legacy")
];

// `spawn(` / `spawnSync(` / `execFile(` / `exec(` as a call, not a method like
// `regex.exec(` (preceded by `.`) and not an identifier like `procSpawn(`.
const CALL_RE = /(?<![.\w])(spawnSync|spawn|execFile|exec)\s*\(/g;
const SANITIZED_RE = /sanitizeChildEnv|assertSpawnEnv/;

/**
 * Strip comments before matching.
 * Why: SANITIZED_RE used to be tested against the raw call text, so a comment
 * mentioning `sanitizeChildEnv` (e.g. "// TODO: still need sanitizeChildEnv here")
 * made a bare `env: process.env` spawn look sanitized and the gate passed.
 * Verified by mutation: bare spawn + that comment => gate falsely PASSed.
 */
function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

function listTs(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) {
    return out;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listTs(full));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      out.push(full);
    }
  }
  return out;
}

/** Extract the full balanced call expression starting at an opening paren. */
function extractCall(text: string, openIdx: number): string {
  let depth = 0;
  let quote = "";
  let escaped = false;
  let inLine = false;
  let inBlock = false;
  for (let i = openIdx; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inLine) {
      if (ch === "\n") {
        inLine = false;
      }
      continue;
    }
    if (inBlock) {
      if (ch === "*" && next === "/") {
        inBlock = false;
        i += 1;
      }
      continue;
    }
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === quote) {
        quote = "";
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      inLine = true;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlock = true;
      i += 1;
      continue;
    }
    if (ch === "(") {
      depth += 1;
      continue;
    }
    if (ch === ")") {
      depth -= 1;
      if (depth === 0) {
        return text.slice(openIdx, i + 1);
      }
    }
  }
  return text.slice(openIdx);
}

function lineOf(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text[i] === "\n") {
      line += 1;
    }
  }
  return line;
}

interface Violation {
  file: string;
  line: number;
  call: string;
}

const violations: Violation[] = [];

for (const file of SCAN_DIRS.flatMap(listTs)) {
  const text = fs.readFileSync(file, "utf8");
  CALL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CALL_RE.exec(text)) !== null) {
    const openIdx = text.indexOf("(", match.index);
    if (openIdx < 0) {
      continue;
    }
    const call = extractCall(text, openIdx);
    if (!SANITIZED_RE.test(stripComments(call))) {
      violations.push({
        file: path.relative(repoRoot, file).replace(/\\/g, "/"),
        line: lineOf(text, match.index),
        call: call.replace(/\s+/g, " ").slice(0, 160)
      });
    }
  }
}

if (violations.length) {
  console.error("FAIL spawn-env: child-process spawn without sanitizeChildEnv/assertSpawnEnv:");
  for (const violation of violations) {
    console.error(`  ${violation.file}:${violation.line}  ${violation.call}`);
  }
  process.exit(1);
}

console.log(
  `PASS spawn-env: every spawn site in gm-daemon src/legacy filters child env (${SCAN_DIRS.length} dirs)`
);
