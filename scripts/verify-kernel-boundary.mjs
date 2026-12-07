import * as fs from "node:fs";
import * as path from "node:path";

const root = process.cwd();
const kernelDir = path.join(root, "packages", "gm-kernel", "src");
const daemonDir = path.join(root, "packages", "gm-daemon", "src");

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) {
    return out;
  }
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      out.push(...walk(full));
    } else if (/\.(ts|tsx|js|mjs|cjs)$/.test(ent.name)) {
      out.push(full);
    }
  }
  return out;
}

const failures = [];

const businessWords = /game|deploy|level|unit|tripo|hermes/i;
let kernelLines = 0;
for (const file of walk(kernelDir)) {
  const text = fs.readFileSync(file, "utf8");
  kernelLines += text.split(/\r?\n/).length;
  text.split(/\r?\n/).forEach((line, index) => {
    if (businessWords.test(line)) {
      failures.push(`${path.relative(root, file)}:${index + 1} business word: ${line.trim()}`);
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
    if (/new-game|deploy/i.test(line)) {
      failures.push(`${path.relative(root, file)}:${index + 1} daemon business flow literal: ${line.trim()}`);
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

console.log(`PASS boundary: kernel ${kernelLines} lines, no business words, no module imports, daemon clean`);
