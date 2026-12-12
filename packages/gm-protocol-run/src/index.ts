/**
 * `platform.run` contract: the shapes a run produces (a reachable URL and its
 * health). Kept separate from the shared protocol so run semantics do not leak
 * into every kind.
 */

export interface RunResult {
  url: string;
  pid?: number;
  jobId?: string;
}

export interface RunHealth {
  ok: boolean;
  status?: number;
  detail?: string;
}
