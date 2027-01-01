/** An error with a code and a plain sentence the screen can show. */
export class MenoError extends Error {
  constructor(readonly code: 'BAD_REQUEST' | 'NOT_FOUND' | 'STALE' | 'UNSAVED' | 'CONFLICT' | 'DISK' | 'REFUSED', message: string, readonly extra: Record<string, unknown> = {}) {
    super(message)
  }
}
