export class ApiError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 503,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

type PgLike = { code?: string; constraint?: string; message?: string; cause?: unknown };

/** Drizzle wraps driver errors; walk the cause chain to the Postgres error. */
export function pgError(err: unknown): PgLike | null {
  let e = err as PgLike | undefined;
  for (let i = 0; e && i < 5; i++) {
    if (typeof e.code === "string" && /^[0-9A-Z]{5}$/.test(e.code)) return e;
    e = e.cause as PgLike | undefined;
  }
  return null;
}
