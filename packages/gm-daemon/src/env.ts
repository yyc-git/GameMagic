/**
 * Child-process environment hygiene (audit #5).
 *
 * Every daemon-spawned process (hermes model runner, proc.exec/proc.spawn)
 * receives this filtered environment instead of the daemon's full
 * `process.env`, so cloud credentials such as GM_TCB_API_KEY_ID,
 * GM_TCB_API_KEY or GM_TEO_CREDENTIALS can never leak into an untrusted
 * execution sandbox.
 */

const BASE_ALLOWED = [
  "PATH",
  "Path",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "TEMP",
  "TMP",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "APPDATA",
  "LOCALAPPDATA",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "WINDIR",
  "COMSPEC",
  "PATHEXT",
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
  "OS",
  "SHELL",
  "TERM",
  "USERNAME",
  "USER"
];

/**
 * Non-secret variables the test stubs and bundled-agent isolation rely on.
 * They are explicitly safe: none match SECRET/KEY/TOKEN/CREDENTIAL/PASSWORD.
 */
const EXTRA_ALLOWED = [
  "GM_HERMES_DB",
  "GM_AGENT_URL",
  "STUB_MODE",
  "STUB_PROMPT",
  "STUB_LOGGED_IN",
  "STUB_LOGIN_OK",
  "STUB_LOG_FILE"
];

const FORBIDDEN_NAME = /(SECRET|KEY|TOKEN|CREDENTIAL|PASSWORD)/i;

/**
 * N4: these variables are not credentials, but they let a caller re-open the
 * arbitrary-code channel that `assertNodeArgs` closes (`NODE_OPTIONS=-r ...`
 * preloads a module; `NODE_PATH` changes module resolution). They are always
 * dropped from child env, including explicit per-call overrides.
 */
const DANGEROUS_ENV = new Set(["NODE_OPTIONS", "NODE_PATH"]);

export function isForbiddenEnvName(name: string): boolean {
  return FORBIDDEN_NAME.test(name);
}

export function isDangerousEnvName(name: string): boolean {
  return DANGEROUS_ENV.has(name.toUpperCase());
}

/**
 * Lint-level invariant (audit N2): an env object that is about to be handed to
 * a child process must not carry a credential-shaped variable. `sanitizeChildEnv`
 * already removes them; this is a fail-closed assertion so a future spawn site
 * that forgets to sanitize blows up loudly instead of leaking.
 */
export function assertSpawnEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && isForbiddenEnvName(key)) {
      throw new Error(`拒绝 spawn：子进程 env 含疑似凭据变量 ${key}`);
    }
  }
  return env;
}

function allowedNames(): Set<string> {
  return new Set([...BASE_ALLOWED, ...EXTRA_ALLOWED]);
}

/**
 * Build a filtered environment. Standard OS variables are kept; explicit
 * overrides are merged in (also filtered); anything whose name looks like a
 * credential is dropped even if it was on the allow-list.
 */
export function sanitizeChildEnv(overrides?: Record<string, string>): NodeJS.ProcessEnv {
  const allowed = allowedNames();
  const out: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) {
      continue;
    }
    if (!allowed.has(key) || isForbiddenEnvName(key) || isDangerousEnvName(key)) {
      continue;
    }
    out[key] = value;
  }
  if (overrides) {
    for (const [key, value] of Object.entries(overrides)) {
      if (
        !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ||
        isForbiddenEnvName(key) ||
        isDangerousEnvName(key)
      ) {
        continue;
      }
      out[key] = value;
    }
  }
  return assertSpawnEnv(out);
}
