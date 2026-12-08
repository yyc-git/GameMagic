import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const STUB_SOURCE = [
  "'use strict';",
  "const fs = require('node:fs');",
  "const args = process.argv.slice(2);",
  "if (process.env.STUB_LOG_FILE) { fs.appendFileSync(process.env.STUB_LOG_FILE, JSON.stringify(args) + '\\n'); }",
  "if (args.indexOf('--version') >= 0) { console.log('CloudBase CLI 0.0.1-stub'); process.exit(0); }",
  "const cmd = args[0];",
  "if (cmd === 'env') {",
  "  if (process.env.STUB_LOGGED_IN === '1') { console.log('logged in'); process.exit(0); }",
  "  console.error('No valid identity');",
  "  process.exit(1);",
  "}",
  "if (cmd === 'login') { process.exit(process.env.STUB_LOGIN_OK === '0' ? 1 : 0); }",
  "if (cmd === 'hosting') { process.exit(process.env.STUB_DEPLOY_OK === '0' ? 1 : 0); }",
  "process.exit(0);"
].join("\n");

export interface TcbStub {
  dir: string;
  entry: string;
  logFile: string;
  credentials: string;
  logins(): string[][];
  cleanup(): void;
}

export function createTcbStub(): TcbStub {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gm-tcb-stub-"));
  const entry = path.join(dir, "tcb-stub.cjs");
  const logFile = path.join(dir, "calls.jsonl");
  const credentials = path.join(dir, "teo-credentials.json");
  fs.writeFileSync(entry, STUB_SOURCE, "utf8");
  fs.writeFileSync(logFile, "", "utf8");
  process.env.GM_TCB_ENTRY = entry;
  process.env.GM_TEO_CREDENTIALS = credentials;
  process.env.STUB_LOG_FILE = logFile;
  delete process.env.GM_TCB_API_KEY_ID;
  delete process.env.GM_TCB_API_KEY;
  delete process.env.GM_TCB_FORCE_LOGGED_IN;

  const stub: TcbStub = {
    dir,
    entry,
    logFile,
    credentials,
    logins() {
      if (!fs.existsSync(logFile)) {
        return [];
      }
      return fs
        .readFileSync(logFile, "utf8")
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line) as string[])
        .filter((args) => args[0] === "login");
    },
    cleanup() {
      delete process.env.GM_TCB_ENTRY;
      delete process.env.GM_TEO_CREDENTIALS;
      delete process.env.STUB_LOG_FILE;
      delete process.env.STUB_LOGGED_IN;
      delete process.env.STUB_LOGIN_OK;
      delete process.env.STUB_DEPLOY_OK;
      delete process.env.GM_TCB_API_KEY_ID;
      delete process.env.GM_TCB_API_KEY;
      try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
      } catch {
        // best effort on Windows file locks
      }
    }
  };
  return stub;
}

export function writeCredentials(stub: TcbStub, id: string, key: string): void {
  fs.writeFileSync(stub.credentials, JSON.stringify({ secretId: id, secretKey: key }), "utf8");
}

export function id36(seed: string): string {
  return seed.padEnd(36, "0").slice(0, 36);
}

export function key32(seed: string): string {
  return seed.padEnd(32, "0").slice(0, 32);
}
