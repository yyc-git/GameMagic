import { ERROR_CODES, type ErrorCode } from "gm-protocol";

export class RpcFailure extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "RpcFailure";
    this.code = code;
    this.status = ERROR_CODES[code];
    this.details = details;
  }
}

export function fail(code: ErrorCode, message: string, details?: unknown): never {
  throw new RpcFailure(code, message, details);
}

export function isRpcFailure(value: unknown): value is RpcFailure {
  return value instanceof RpcFailure;
}
