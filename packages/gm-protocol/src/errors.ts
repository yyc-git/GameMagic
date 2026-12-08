export const ERROR_CODES = {
  E_BAD_REQUEST: 400,
  E_UNAUTHORIZED: 401,
  E_FORBIDDEN: 403,
  E_NOT_FOUND: 404,
  E_METHOD_NOT_FOUND: 404,
  E_CONFLICT: 409,
  E_PAYLOAD_TOO_LARGE: 413,
  E_TIMEOUT: 408,
  E_FS_ESCAPE: 403,
  E_SPAWN_DENIED: 403,
  E_HERMES_UNAVAILABLE: 503,
  E_HERMES_SESSION_NOT_FOUND: 404,
  E_AUTH_REQUIRED: 401,
  E_INTERNAL: 500
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export function errorStatus(code: ErrorCode): number {
  return ERROR_CODES[code];
}
