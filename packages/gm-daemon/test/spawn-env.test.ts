import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { CageSpec } from "gm-protocol";

// Node's builtin exports are non-configurable, so jest.spyOn cannot redefine
// them. Mock the module once and wrap the real implementations instead; this
// lets us observe exactly what env each spawn site passes.
jest.mock("node:child_process", () => {
  const actual = jest.requireActual("node:child_process");
  return {
    ...actual,
    spawnSync: jest.fn((...args: unknown[]) =>
      (actual.spawnSync as (...a: unknown[]) => unknown)(...args)
    ),
    exec: jest.fn((...args: unknown[]) => (actual.exec as (...a: unknown[]) => unknown)(...args))
  };
});

// eslint-disable-next-line import/first
import { exec, spawnSync } from "node:child_process";
// eslint-disable-next-line import/first
import { makePatch, runCage } from "../src/cage";
// eslint-disable-next-line import/first
import { health } from "../src/core";
// eslint-disable-next-line import/first
import { hermesStatus } from "../src/hermes";
// eslint-disable-next-line import/first
import { tcbStatus } from "../src/tcb";

// N2: four concrete assertions, one per previously-unfiltered spawn site.

const SECRET = "SECRET_SENTINEL";

interface CapturedCall {
  command: unknown;
  args: unknown[];
  options: { env?: NodeJS.ProcessEnv } & Record<string, unknown>;
}

function capture(mock: jest.Mock): CapturedCall[] {
  return mock.mock.calls.map((call) => {
    const [command, second, third] = call as unknown[];
    if (Array.isArray(second)) {
      return { command, args: second, options: (third ?? {}) as CapturedCall["options"] };
    }
    return { command, args: [], options: (second ?? {}) as CapturedCall["options"] };
  });
}

function assertNoSecret(env: NodeJS.ProcessEnv | undefined): void {
  expect(env).toBeDefined();
  expect(JSON.stringify(env)).not.toContain(SECRET);
  expect(env?.GM_TCB_API_KEY).toBeUndefined();
}

function baseSpec(overrides: Partial<CageSpec> = {}): CageSpec {
  return {
    scope: ["index.html"],
    mechanismPaths: [],
    dependenciesLocked: true,
    runtime: { path: "index.html", selector: "body" },
    ...overrides
  };
}

let root = "";
let project = "";

function setupProject(extra: (dir: string) => void = () => undefined): void {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-spawn-env-"));
  project = path.join(root, "demo");
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(
    path.join(project, "index.html"),
    '<!doctype html><html><body><main id="app">hello</main></body></html>\n',
    "utf8"
  );
  fs.writeFileSync(
    path.join(project, "package.json"),
    JSON.stringify({ name: "demo", version: "1.0.0", dependencies: {}, scripts: {} }, null, 2),
    "utf8"
  );
  extra(project);
}

const spawnSyncMock = spawnSync as unknown as jest.Mock;
const execMock = exec as unknown as jest.Mock;

beforeEach(() => {
  process.env.GM_REPO_ROOT = path.resolve(__dirname, "../../..");
  process.env.GM_TCB_API_KEY = SECRET;
});

afterEach(() => {
  spawnSyncMock.mockClear();
  execMock.mockClear();
  execMock.mockReset();
  delete process.env.GM_REPO_ROOT;
  delete process.env.GM_TCB_API_KEY;
  delete process.env.GM_HERMES_ENTRY;
  if (root) {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
    root = "";
  }
});

describe("child process env sanitation (N2)", () => {
  test("cage gate #5 (tsc) does not inherit credentials", async () => {
    setupProject();
    await runCage(
      baseSpec({ scope: ["src/x.ts"] }),
      makePatch({ "src/x.ts": "export const x: number = 1;\n" }),
      project
    );
    const tscCall = capture(spawnSyncMock).find((call) =>
      call.args.some((arg) => String(arg) === "--noEmit")
    );
    expect(tscCall).toBeTruthy();
    assertNoSecret(tscCall?.options.env);
  });

  test("cage gate #7 (jest) does not inherit credentials", async () => {
    setupProject((dir) => {
      fs.writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify(
          { name: "demo", version: "1.0.0", dependencies: {}, scripts: { test: "jest" } },
          null,
          2
        ),
        "utf8"
      );
      const specs = path.join(dir, ".gamemagic", "specs", "inherited");
      fs.mkdirSync(specs, { recursive: true });
      fs.writeFileSync(
        path.join(specs, "sample.feature"),
        ["Feature: inherited", "  Scenario: keeps working", "    Given something"].join("\n"),
        "utf8"
      );
      fs.writeFileSync(
        path.join(dir, "ok.test.js"),
        "test('ok', () => { expect(1).toBe(1); });\n",
        "utf8"
      );
    });
    await runCage(
      baseSpec(),
      makePatch({ "index.html": fs.readFileSync(path.join(project, "index.html"), "utf8") }),
      project
    );
    const jestCall = capture(spawnSyncMock).find((call) =>
      call.args.some(
        (arg) => String(arg) === "--rootDir" || String(arg) === "--runInBand"
      )
    );
    expect(jestCall).toBeTruthy();
    assertNoSecret(jestCall?.options.env);
  });

  test("hermes --version probe does not inherit credentials", () => {
    const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "gm-hermes-stub-"));
    const stub = path.join(stubDir, "hermes.cjs");
    fs.writeFileSync(stub, "process.stdout.write('1.2.3');\n", "utf8");
    process.env.GM_HERMES_ENTRY = stub;

    const status = hermesStatus();
    expect(status.available).toBe(true);
    const versionCall = capture(spawnSyncMock).find((call) =>
      call.args.some((arg) => String(arg) === "--version")
    );
    expect(versionCall).toBeTruthy();
    assertNoSecret(versionCall?.options.env);
    fs.rmSync(stubDir, { recursive: true, force: true });
  });

  test("tcb CLI does not inherit credentials (N2 residual)", () => {
    const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "gm-tcb-stub-"));
    const stub = path.join(stubDir, "tcb.cjs");
    fs.writeFileSync(stub, "process.stdout.write('env list ok');\n", "utf8");
    process.env.GM_TCB_ENTRY = stub;
    try {
      const status = tcbStatus();
      expect(status.available).toBe(true);
      const tcbCall = capture(spawnSyncMock).find((call) =>
        call.args.some((arg) => String(arg) === "env")
      );
      expect(tcbCall).toBeTruthy();
      assertNoSecret(tcbCall?.options.env);
    } finally {
      delete process.env.GM_TCB_ENTRY;
      fs.rmSync(stubDir, { recursive: true, force: true });
    }
  });

  test("core.probeHermes exec does not inherit credentials", async () => {
    let captured: { options?: { env?: NodeJS.ProcessEnv } } = {};
    execMock.mockImplementationOnce(
      (
        _command: string,
        options: { env?: NodeJS.ProcessEnv },
        callback: (err: Error | null, stdout: string, stderr: string) => void
      ) => {
        captured = { options };
        callback(null, "hermes 9.9.9", "");
        return {} as unknown;
      }
    );

    const result = await health();
    expect(result.hermes.available).toBe(true);
    assertNoSecret(captured.options?.env);
  });
});
