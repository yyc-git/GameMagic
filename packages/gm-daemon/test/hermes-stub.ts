import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const STUB_SOURCE = [
  "'use strict';",
  "const { DatabaseSync } = require('node:sqlite');",
  "const path = require('node:path');",
  "const args = process.argv.slice(2);",
  "let dir = '';",
  "for (let i = 0; i < args.length; i += 1) {",
  "  if (args[i] === '--in') { dir = args[i + 1]; i += 1; }",
  "}",
  "if (args.indexOf('--version') >= 0) { console.log('hermes-stub 0.0.1'); process.exit(0); }",
  "const dbPath = process.env.GM_HERMES_DB;",
  "const mode = process.env.STUB_MODE || 'full';",
  "function sleep(ms) { const sab = new SharedArrayBuffer(4); Atomics.wait(new Int32Array(sab), 0, 0, ms); }",
  "if (mode === 'sleep') { sleep(30000); }",
  "const db = new DatabaseSync(dbPath);",
  "db.exec('PRAGMA busy_timeout=5000;');",
  "db.exec('CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, cwd TEXT, started_at TEXT, model TEXT, title TEXT, message_count INTEGER)');",
  "db.exec('CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, role TEXT, content TEXT, reasoning TEXT, reasoning_content TEXT, reasoning_details TEXT, tool_calls TEXT, tool_name TEXT, display_kind TEXT, timestamp TEXT)');",
  "if (mode !== 'no_session') {",
  "  const id = 'stub-' + Date.now() + '-' + Math.random().toString(16).slice(2);",
  "  const now = new Date().toISOString();",
  "  db.prepare('INSERT INTO sessions (id,cwd,started_at,model,title,message_count) VALUES (?,?,?,?,?,?)').run(id, dir, now, 'stub', 'stub', mode === 'noop' ? 0 : 6);",
  "  if (mode === 'full') {",
  "    const insert = db.prepare('INSERT INTO messages (session_id,role,content,reasoning,reasoning_content,reasoning_details,tool_calls,tool_name,display_kind,timestamp) VALUES (?,?,?,?,?,?,?,?,?,?)');",
  "    const t = Date.now();",
  "    insert.run(id, 'user', process.env.STUB_PROMPT || '把首页标题改成测试标题', null, null, null, null, null, null, new Date(t).toISOString());",
  "    insert.run(id, 'assistant', null, null, null, null, JSON.stringify([{ name: 'read', arguments: '{}' }]), null, null, new Date(t + 1).toISOString());",
  "    insert.run(id, 'assistant', null, '先规划步骤，然后修改首页标题。', null, null, null, null, null, new Date(t + 2).toISOString());",
  "    insert.run(id, 'assistant', null, null, null, null, JSON.stringify([{ name: 'write', arguments: '{}' }]), null, null, new Date(t + 3).toISOString());",
  "    insert.run(id, 'assistant', null, null, null, null, JSON.stringify([{ name: 'run', arguments: '{}' }]), null, null, new Date(t + 4).toISOString());",
  "    insert.run(id, 'assistant', '已完成：首页标题已更新为测试标题。', null, null, null, null, null, null, new Date(t + 5).toISOString());",
  "  }",
  "  db.close();",
  "}",
  "process.exit(0);"
].join("\n");

export interface HermesStub {
  entry: string;
  dbPath: string;
  dir: string;
  cleanup(): void;
}

export function createHermesStub(mode: string): HermesStub {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gm-hermes-stub-"));
  const entry = path.join(dir, "hermes-stub.cjs");
  const dbPath = path.join(dir, "state.db");
  fs.writeFileSync(entry, STUB_SOURCE, "utf8");
  process.env.GM_HERMES_ENTRY = entry;
  process.env.GM_HERMES_DB = dbPath;
  process.env.STUB_MODE = mode;
  return {
    entry,
    dbPath,
    dir,
    cleanup() {
      delete process.env.GM_HERMES_ENTRY;
      delete process.env.GM_HERMES_DB;
      delete process.env.STUB_MODE;
      delete process.env.STUB_PROMPT;
      try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
      } catch {
        // best effort on Windows file locks
      }
    }
  };
}

export function clearHermesEnv(): void {
  delete process.env.GM_HERMES_ENTRY;
  delete process.env.GM_HERMES_DB;
  delete process.env.STUB_MODE;
  delete process.env.STUB_PROMPT;
}
