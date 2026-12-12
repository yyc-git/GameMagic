#!/usr/bin/env node
/**
 * P0-4b flow-parity check (the pre-deletion proof for `flow-*`).
 *
 * Feeds the SAME input to both edit implementations and compares their output:
 *
 *   runtime path : `platform.edit` (platform-modules/platform-edit) driven by
 *                  `runModule` from `gm-flow-runtime` — capability-match then
 *                  generate-patch.
 *   legacy path  : `flow-ai-edit` (platform-modules/flow-ai-edit) — run() for
 *                  the proposal, then applyProposal() to build the work copy.
 *
 * Both run against an in-memory fake daemon (fs / work.* / events) seeded with
 * the real scaffold template. We compare the proposal fields, the per-file work
 * diff (path, status) and the final target-file content.
 *
 * WHY tsx RE-EXEC: `packages/gm-flow-runtime/src/index.ts` imports `./executor`
 * WITHOUT a file extension. Node's built-in TypeScript support (type-stripping)
 * does not add extensions, so a bare `node` run dies with
 *   Cannot find module '.../src/executor' imported from '.../src/index.ts'
 * The project runs every other TS script through tsx (see package.json), so we
 * do the same: if we are not already running under `--import tsx`, re-exec
 * ourselves with it. This makes BOTH invocations work:
 *   node scripts/flow-parity-check.mjs
 *   node --import tsx scripts/flow-parity-check.mjs
 *
 * Self-proof (anti false-green): each side records the actual module + function
 * it invoked, and every compared field is printed with its value on both sides.
 *
 * Reverse-verification hook: pass `--mutate` (or set PARITY_MUTATE=1) to force an
 * intentional divergence on the runtime side. The comparison MUST then report a
 * mismatch and exit 1 — that is the only way to prove the comparator is live.
 *
 * Exit code: 0 when identical, 1 when they diverge (with the diff printed).
 * A runtime/legacy error (e.g. legacy flow-ai-edit cannot load) also exits 1.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import * as crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// ---------------------------------------------------------------------------
// tsx re-exec guard: make bare `node` behave exactly like `node --import tsx`.
// ---------------------------------------------------------------------------
const SELF = fileURLToPath(import.meta.url);
const underTsx =
  process.execArgv.includes("tsx") ||
  (() => {
    const i = process.execArgv.indexOf("--import");
    return i >= 0 && process.execArgv[i + 1] === "tsx";
  })();
if (!underTsx && !process.env.PARITY_TSX_REEXEC) {
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", SELF, ...process.argv.slice(2)],
    {
      stdio: "inherit",
      env: { ...process.env, PARITY_TSX_REEXEC: "1" },
      cwd: process.cwd()
    }
  );
  process.exit(result.status ?? (result.error ? 1 : 0));
}

const repo = process.cwd();

// A stable, deterministic input. `加一句"你好世界"` matches the add-index-text
// capability through the quoted-text extractor in both implementations.
const INPUT = {
  prompt: '在页面加一句"你好世界"',
  project: { id: "parity-demo", name: "parity-demo", requirement: "做一个游戏" }
};

// Reverse-verification switch: deliberately corrupt the runtime-side proposal so
// the comparator must catch it.
const MUTATE =
  process.argv.includes("--mutate") || process.env.PARITY_MUTATE === "1";

const templateFile = path.join(
  repo,
  "asset-lib",
  "template",
  "game-scaffold",
  "files",
  "index.html"
);
const targetFile = "index.html";

/** One independent fake daemon per side so runs cannot interfere. */
function makeFakeDaemon(seedFiles) {
  const files = new Map(Object.entries(seedFiles));
  const events = [];
  let workCreateCount = 0;
  const runDirs = new Map();

  function clone() {
    return new Map(files);
  }

  const rpc = {
    async call(method, params) {
      switch (method) {
        case "work.create": {
          workCreateCount += 1;
          const runId = `run-${workCreateCount}`;
          // Each run starts from the current baseline files.
          runDirs.set(runId, { base: clone(), override: new Map() });
          return { runId, baseDir: `.fake/${runId}`, files: files.size };
        }
        case "fs.read": {
          const ref = params.ref;
          const runId = ref.runId;
          const dir = runDirs.get(runId);
          if (!dir) {
            throw Object.assign(new Error("E_NOT_FOUND"), { code: "E_NOT_FOUND" });
          }
          const content = dir.override.has(ref.path)
            ? dir.override.get(ref.path)
            : dir.base.get(ref.path);
          if (content === undefined) {
            throw Object.assign(
              new Error(`E_NOT_FOUND ${ref.path}`),
              { code: "E_NOT_FOUND" }
            );
          }
          return { content };
        }
        case "fs.write": {
          const ref = params.ref;
          const dir = runDirs.get(ref.runId);
          if (!dir) {
            throw Object.assign(new Error("E_NOT_FOUND"), { code: "E_NOT_FOUND" });
          }
          dir.override.set(ref.path, params.content);
          return { bytes: Buffer.byteLength(params.content ?? "", "utf8") };
        }
        case "work.diff": {
          const dir = runDirs.get(params.runId);
          if (!dir) {
            throw Object.assign(new Error("E_NOT_FOUND"), { code: "E_NOT_FOUND" });
          }
          const out = [];
          const paths = new Set([...dir.base.keys(), ...dir.override.keys()]);
          for (const p of [...paths].sort()) {
            const before = dir.base.get(p);
            const after = dir.override.has(p) ? dir.override.get(p) : before;
            if (before === after) {
              continue;
            }
            const status = before === undefined ? "added" : after === undefined ? "deleted" : "modified";
            out.push({
              path: p,
              status,
              additions: 0,
              deletions: 0,
              unified: "",
              binary: false,
              sizeOld: before ? before.length : 0,
              sizeNew: after ? after.length : 0
            });
          }
          return {
            files: out,
            stats: {
              added: out.filter((f) => f.status === "added").length,
              modified: out.filter((f) => f.status === "modified").length,
              deleted: out.filter((f) => f.status === "deleted").length
            }
          };
        }
        case "work.discard": {
          runDirs.delete(params.runId);
          return { discarded: true };
        }
        case "state.events.append":
        case "state.events.list":
          return method.endsWith("append") ? { ok: true } : [];
        case "hermes.run":
          // Legacy freeform path should never be reached for a matched capability.
          throw Object.assign(new Error("E_UNEXPECTED_HERMES"), {
            code: "E_UNEXPECTED_HERMES"
          });
        default:
          throw Object.assign(new Error(`E_METHOD_NOT_FOUND ${method}`), {
            code: "E_METHOD_NOT_FOUND"
          });
      }
    }
  };

  const ctx = {
    modId: "parity",
    protocolVersion: "0.2.0",
    project: INPUT.project,
    rpc,
    events: { list: () => [], subscribe: () => () => undefined },
    ui: { mount: () => undefined, toast: () => undefined },
    async append(type, payload = {}) {
      events.push({ type, payload });
      return { seq: events.length, type, payload };
    },
    log() {}
  };

  function finalContent(runId) {
    const dir = runDirs.get(runId);
    if (!dir) {
      return undefined;
    }
    return dir.override.has(targetFile) ? dir.override.get(targetFile) : dir.base.get(targetFile);
  }

  return { ctx, rpc, finalContent, events, runDirs };
}

function summarizeProposal(proposal) {
  if (!proposal) {
    return null;
  }
  return {
    capabilityId: proposal.capabilityId,
    params: proposal.params,
    target: proposal.target,
    preview: proposal.preview
  };
}

function summarizeDiff(diff) {
  if (!diff) {
    return null;
  }
  return diff.files
    .map((file) => `${file.path}:${file.status}`)
    .sort()
    .join(", ");
}

async function runRuntime(baseline) {
  // SELF-PROOF: record exactly which module + exported function we invoke.
  const runtimeMod = await import("../packages/gm-flow-runtime/src/index.ts");
  const { runModule, mergeModuleDefinition } = runtimeMod;
  const trace = {
    module: "packages/gm-flow-runtime/src/index.ts",
    functions: ["runModule (packages/gm-flow-runtime/src/executor.ts)"],
    ops: [],
    definitionSource: "platform-modules/platform-edit/src/module.json"
  };

  const rootModule = JSON.parse(
    fs.readFileSync(path.join(repo, "platform-modules", "platform-edit", "module.json"), "utf8")
  );
  const sourceModule = JSON.parse(
    fs.readFileSync(
      path.join(repo, "platform-modules", "platform-edit", "src", "module.json"),
      "utf8"
    )
  );
  const definition = mergeModuleDefinition(rootModule, sourceModule, "platform-edit");

  // capability-match only (stop before cage/preview/review, which need a real
  // daemon + browser). generate-patch is run as a second module pass, mirroring
  // platform-edit.run() + applyProposal() but without the later gate steps.
  const matchPhase = {
    ...definition,
    steps: definition.steps.filter((step) => step.id === "capability-match")
  };
  const patchPhase = {
    ...definition,
    steps: definition.steps.filter((step) => step.id === "generate-patch")
  };
  trace.ops = definition.steps
    .filter((step) => step.id === "capability-match" || step.id === "generate-patch")
    .map((step) => `${step.id} -> ${step.op}`);

  const fake = makeFakeDaemon(baseline);
  const matchResult = await runModule(matchPhase, fake.ctx, {
    prompt: INPUT.prompt,
    verify: "bdd"
  });
  if (!matchResult.ok) {
    throw new Error(
      `runtime capability-match failed: ${matchResult.error?.code} ${matchResult.error?.message}`
    );
  }
  const proposal = matchResult.state.proposal;
  const patchResult = await runModule(
    patchPhase,
    fake.ctx,
    { prompt: INPUT.prompt, verify: "bdd" },
    { initialState: { proposal } }
  );
  if (!patchResult.ok) {
    throw new Error(
      `runtime generate-patch failed: ${patchResult.error?.code} ${patchResult.error?.message}`
    );
  }
  const runId = patchResult.state.runId;

  // Reverse-verification: only the runtime side is corrupted, so a working
  // comparator MUST flag it as divergent.
  let comparedProposal = proposal;
  if (MUTATE) {
    comparedProposal = {
      ...proposal,
      params: { ...proposal.params, text: `${proposal.params?.text ?? ""} [MUTATED]` }
    };
    trace.functions.push("<<MUTATED params.text with suffix>>");
  }

  return {
    proposal: summarizeProposal(comparedProposal),
    diff: summarizeDiff(patchResult.state.diff),
    content: fake.finalContent(runId),
    runId,
    trace
  };
}

async function runLegacy(baseline) {
  // SELF-PROOF: record exactly which module + exported function we invoke.
  // The legacy implementation was the `flow-ai-edit` module. It is frozen into
  // a fixture so the parity proof keeps comparing runtime against the exact
  // pre-merge behaviour even after the module is deleted.
  const legacy = await import("./fixtures/legacy-flow-ai-edit/index.ts");
  const trace = {
    module: "scripts/fixtures/legacy-flow-ai-edit/index.ts",
    functions: ["run (legacy index.ts)", "applyProposal (legacy index.ts)"],
    ops: [],
    rulesSource: "scripts/fixtures/legacy-flow-ai-edit/capability-rules.json"
  };

  const fake = makeFakeDaemon(baseline);
  const runResult = await legacy.run(fake.ctx, INPUT.prompt);
  if (!runResult.ok) {
    throw new Error(
      `legacy run failed: ${runResult.classification} ${runResult.error ?? ""}`
    );
  }
  const proposal = runResult.proposal;
  const applyResult = await legacy.applyProposal(fake.ctx, proposal);
  if (!applyResult.ok) {
    throw new Error(
      `legacy applyProposal failed: ${applyResult.classification ?? ""} ${applyResult.error ?? ""}`
    );
  }
  return {
    proposal: summarizeProposal(proposal),
    diff: summarizeDiff(applyResult.diff),
    content: fake.finalContent(applyResult.runId),
    runId: applyResult.runId,
    trace
  };
}

function firstDiffLines(a, b, limit = 12) {
  if (a === b) {
    return [];
  }
  const la = String(a ?? "").split("\n");
  const lb = String(b ?? "").split("\n");
  const lines = [];
  const max = Math.max(la.length, lb.length);
  for (let i = 0; i < max && lines.length < limit; i += 1) {
    if (la[i] !== lb[i]) {
      lines.push(`  line ${i + 1}:`);
      lines.push(`    runtime: ${JSON.stringify(la[i])}`);
      lines.push(`    legacy : ${JSON.stringify(lb[i])}`);
    }
  }
  return lines;
}

function printTrace(label, trace) {
  console.log(`  [${label}] module  : ${trace.module}`);
  for (const fn of trace.functions) {
    console.log(`  [${label}] function: ${fn}`);
  }
  for (const op of trace.ops) {
    console.log(`  [${label}] step/op : ${op}`);
  }
  if (trace.definitionSource) {
    console.log(`  [${label}] defn    : ${trace.definitionSource}`);
  }
  if (trace.rulesSource) {
    console.log(`  [${label}] rules   : ${trace.rulesSource}`);
  }
}

async function main() {
  if (!fs.existsSync(templateFile)) {
    console.error(`FAIL flow-parity: baseline template not found: ${templateFile}`);
    process.exit(1);
  }
  const baseline = { [targetFile]: fs.readFileSync(templateFile, "utf8") };

  let runtime;
  let legacy;
  try {
    runtime = await runRuntime(baseline);
  } catch (err) {
    console.error(`FAIL flow-parity: runtime path error: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
  try {
    legacy = await runLegacy(baseline);
  } catch (err) {
    console.error(`FAIL flow-parity: legacy path error: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }

  const checks = [
    {
      label: "proposal.capabilityId",
      ok: runtime.proposal?.capabilityId === legacy.proposal?.capabilityId,
      r: JSON.stringify(runtime.proposal?.capabilityId),
      l: JSON.stringify(legacy.proposal?.capabilityId)
    },
    {
      label: "proposal.params",
      ok: JSON.stringify(runtime.proposal?.params) === JSON.stringify(legacy.proposal?.params),
      r: JSON.stringify(runtime.proposal?.params),
      l: JSON.stringify(legacy.proposal?.params)
    },
    {
      label: "proposal.target",
      ok: JSON.stringify(runtime.proposal?.target) === JSON.stringify(legacy.proposal?.target),
      r: JSON.stringify(runtime.proposal?.target),
      l: JSON.stringify(legacy.proposal?.target)
    },
    {
      label: "proposal.preview",
      ok: runtime.proposal?.preview === legacy.proposal?.preview,
      r: JSON.stringify(runtime.proposal?.preview),
      l: JSON.stringify(legacy.proposal?.preview)
    },
    {
      label: "work diff files",
      ok: runtime.diff === legacy.diff,
      r: runtime.diff,
      l: legacy.diff
    },
    {
      label: "target file content",
      ok: runtime.content === legacy.content,
      r: `<${Buffer.byteLength(runtime.content ?? "", "utf8")} bytes>`,
      l: `<${Buffer.byteLength(legacy.content ?? "", "utf8")} bytes>`
    },
    // Guard against empty comparison: both sides must have produced a proposal
    // and a non-empty diff, otherwise "equal" is meaningless.
    {
      label: "proposal present (both sides)",
      ok: Boolean(runtime.proposal) && Boolean(legacy.proposal),
      r: String(Boolean(runtime.proposal)),
      l: String(Boolean(legacy.proposal))
    },
    {
      label: "work diff non-empty (both sides)",
      ok: Boolean(runtime.diff) && Boolean(legacy.diff),
      r: runtime.diff ?? "<none>",
      l: legacy.diff ?? "<none>"
    }
  ];

  const failed = checks.filter((c) => !c.ok);
  const mode = MUTATE ? " [MUTATE]" : "";
  if (failed.length === 0) {
    console.log(`PASS flow-parity${mode}: platform.edit (runtime) == flow-ai-edit (legacy)`);
    console.log(`  input         : ${INPUT.prompt}`);
    printTrace("runtime", runtime.trace);
    printTrace("legacy ", legacy.trace);
    console.log("  --- compared fields (runtime == legacy) ---");
    for (const c of checks) {
      console.log(`  ${c.label.padEnd(34)} : ${c.r}`);
    }
    console.log(`  content bytes : ${Buffer.byteLength(runtime.content ?? "", "utf8")}`);
    process.exit(0);
  }

  console.error(
    `FAIL flow-parity${mode}: ${failed.length} of ${checks.length} comparison(s) diverge`
  );
  printTrace("runtime", runtime.trace);
  printTrace("legacy ", legacy.trace);
  console.error("  --- compared fields ---");
  for (const check of checks) {
    const mark = check.ok ? "ok  " : "DIFF";
    console.error(`  [${mark}] ${check.label}`);
    console.error(`     runtime: ${check.r}`);
    console.error(`     legacy : ${check.l}`);
  }
  const contentCheck = checks.find((c) => c.label === "target file content");
  if (contentCheck && !contentCheck.ok) {
    for (const line of firstDiffLines(runtime.content, legacy.content)) {
      console.error(line);
    }
  }
  process.exit(1);
}

main().catch((err) => {
  console.error(`FAIL flow-parity: ${err instanceof Error ? err.stack ?? err.message : err}`);
  process.exit(1);
});
