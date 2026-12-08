import * as fs from "node:fs";
import * as path from "node:path";

const root = process.cwd();
const kernelDir = path.join(root, "packages", "gm-kernel", "src");
const daemonDir = path.join(root, "packages", "gm-daemon", "src");

function walk(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) {
    return out;
  }
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      out.push(...walk(full));
    } else if (/\.(ts|tsx)$/.test(ent.name)) {
      out.push(full);
    }
  }
  return out;
}

const failures: string[] = [];

const kernelBusinessWords = /new-game|run-game|deploy|project|home|flow|tripo|game|level|unit/i;
const daemonFlowWords = /new-game|run-game|deploy|flow-logic/i;
const primitiveMisuse = /\bproc\.(exec|spawn|poll|kill|logs)\b|\bwork\.(create|diff|apply|discard)\b|\bauth\.tcb\b|\bhermes\.(run|sessions|messages)\b/;
const concatPatterns = [
  {
    label: "suspicious string concatenation",
    re: /(?:["'`])[A-Za-z][A-Za-z0-9_-]*(?:["'`])\s*\+\s*(?:["'`])[A-Za-z]/
  },
  {
    label: "suspicious array join",
    re: /\[\s*(?:["'`])[^"'`]+(?:["'`])\s*,\s*(?:["'`])[^"'`]+(?:["'`])\s*\]\s*\.join\(\s*(?:["'`]){2}\s*\)/
  }
];

let kernelLines = 0;
for (const file of walk(kernelDir)) {
  const text = fs.readFileSync(file, "utf8");
  kernelLines += text.split(/\r?\n/).length;
  text.split(/\r?\n/).forEach((line, index) => {
    if (kernelBusinessWords.test(line)) {
      failures.push(`${path.relative(root, file)}:${index + 1} business word: ${line.trim()}`);
    }
    if (primitiveMisuse.test(line)) {
      failures.push(`${path.relative(root, file)}:${index + 1} primitive misuse: ${line.trim()}`);
    }
  });
}

if (kernelLines > 1000) {
  failures.push(`kernel line count ${kernelLines} > 1000`);
}

for (const file of walk(kernelDir)) {
  const text = fs.readFileSync(file, "utf8");
  if (/game-modules|platform-modules/.test(text)) {
    failures.push(`${path.relative(root, file)} imports external modules`);
  }
}

for (const file of walk(daemonDir)) {
  const text = fs.readFileSync(file, "utf8");
  text.split(/\r?\n/).forEach((line, index) => {
    if (daemonFlowWords.test(line)) {
      failures.push(`${path.relative(root, file)}:${index + 1} daemon business flow literal: ${line.trim()}`);
    }
  });
}

for (const file of [...walk(kernelDir), ...walk(daemonDir)]) {
  const text = fs.readFileSync(file, "utf8");
  text.split(/\r?\n/).forEach((line, index) => {
    for (const { label, re } of concatPatterns) {
      if (re.test(line)) {
        failures.push(`${path.relative(root, file)}:${index + 1} ${label}: ${line.trim()}`);
      }
    }
  });
}

if (failures.length) {
  console.error("FAIL boundary: " + failures.length + " violation(s)");
  for (const item of failures) {
    console.error(" - " + item);
  }
  process.exit(1);
}

console.log(
  `PASS boundary: kernel ${kernelLines} lines, no business words, no primitive misuse, no module imports, daemon clean, no obfuscation`
);
