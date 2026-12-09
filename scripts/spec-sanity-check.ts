import * as fs from "node:fs";
import * as path from "node:path";

/**
 * D29 machine gate for BDD scenarios.
 * - every Scenario has Given / When / Then (Background may supply Given)
 * - every .feature has a matching steps file that references it
 * - steps files contain no skipped / trivial assertions
 */

const repo = process.cwd();
const specDirs = [
  path.join(repo, "specs"),
  path.join(repo, "笔记", "项目文档", "changes", "2026-12-08-v02-arch", "specs"),
  path.join(repo, "packages", "gm-daemon", "test")
];

function listFiles(dir: string, ext: string): string[] {
  if (!fs.existsSync(dir)) {
    return [];
  }
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(ext))
    .map((name) => path.join(dir, name));
}

function listTestFiles(): string[] {
  const out: string[] = [];
  const stack = [repo];
  while (stack.length) {
    const current = stack.pop() as string;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".tmp") {
        continue;
      }
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (
        entry.name.endsWith(".test.ts") ||
        entry.name.endsWith(".test.tsx") ||
        entry.name.endsWith(".steps.ts") ||
        entry.name.endsWith(".steps.tsx")
      ) {
        out.push(full);
      }
    }
  }
  return out;
}

const failures: string[] = [];
const featureFiles: string[] = [];
for (const dir of specDirs) {
  featureFiles.push(...listFiles(dir, ".feature"));
}
const testFiles = listTestFiles();
const testSources = testFiles.map((file) => ({ file, text: fs.readFileSync(file, "utf8") }));

let scenarioTotal = 0;
for (const feature of featureFiles) {
  const text = fs.readFileSync(feature, "utf8");
  const lines = text.split(/\r?\n/);
  const backgroundLines: string[] = [];
  const scenarios: { name: string; lines: string[] }[] = [];
  let inBackground = false;
  let current: { name: string; lines: string[] } | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^Background:/.test(trimmed)) {
      inBackground = true;
      current = null;
      continue;
    }
    if (/^Scenario(?: Outline)?:/.test(trimmed)) {
      inBackground = false;
      current = { name: trimmed, lines: [] };
      scenarios.push(current);
      scenarioTotal += 1;
      continue;
    }
    if (current) {
      current.lines.push(trimmed);
    } else if (inBackground) {
      backgroundLines.push(trimmed);
    }
  }

  for (const scenario of scenarios) {
    const steps = [...backgroundLines, ...scenario.lines];
    const has = (keyword: string) => steps.some((line) => new RegExp(`^${keyword}\\b`).test(line));
    if (!has("Given")) {
      failures.push(`${path.basename(feature)} :: ${scenario.name} missing Given`);
    }
    if (!has("When")) {
      failures.push(`${path.basename(feature)} :: ${scenario.name} missing When`);
    }
    if (!has("Then")) {
      failures.push(`${path.basename(feature)} :: ${scenario.name} missing Then`);
    }
  }

  const base = path.basename(feature, ".feature");
  const quotedName = `"${path.basename(feature)}"`;
  const referenced = testSources.some((source) => source.text.includes(quotedName));
  if (!referenced) {
    failures.push(`${base}.feature has no steps file referencing it`);
  } else {
    const matching = testSources.find((source) => source.text.includes(quotedName));
    if (matching) {
      const count = (matching.text.match(/\btest\(/g) ?? []).length;
      if (count < scenarios.length) {
        failures.push(
          `${base}.feature has ${scenarios.length} scenarios but ${path.basename(
            matching.file
          )} only defines ${count} test() blocks`
        );
      }
    }
  }
}

const banned = [
  { label: "expect(true)", re: /expect\(\s*true\s*\)/ },
  { label: "skip", re: /\b(?:test|it|describe)\.skip\(|\bxit\(|\bxdescribe\(/ },
  { label: "todo", re: /\b(?:test|it)\.todo\(/ }
];
for (const source of testSources) {
  for (const rule of banned) {
    if (rule.re.test(source.text)) {
      failures.push(`${path.relative(repo, source.file)} contains banned ${rule.label}`);
    }
  }
}

if (failures.length) {
  console.error(`FAIL spec-sanity: ${failures.length} issue(s), ${scenarioTotal} scenarios scanned`);
  for (const item of failures) {
    console.error(" - " + item);
  }
  process.exit(1);
}

const stepsFileCount = testFiles.filter(
  (file) => file.endsWith(".steps.ts") || file.endsWith(".steps.tsx")
).length;
console.log(
  `PASS spec-sanity: ${featureFiles.length} feature files, ${scenarioTotal} scenarios, ${stepsFileCount} steps files`
);
