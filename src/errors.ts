/**
 * Domain error taxonomy for `liweneval-dsh`.
 *
 * @module liweneval-dsh/errors
 */

export type LiwenEvalErrorCode =
  | 'LIWENEVAL_KERNEL_UNAVAILABLE'
  | 'LIWENEVAL_KERNEL_ERROR'
  | 'LIWENEVAL_COMPILE_ERROR'
  | 'LIWENEVAL_TRACE_INVALID'
  | 'LIWENEVAL_POLICY_NOT_FOUND'
  | 'LIWENEVAL_WORKSPACE_REQUIRED'
  | 'LIWENEVAL_PATH_OUTSIDE_WORKSPACE'
  | 'LIWENEVAL_FILE_TOO_LARGE'
  | 'LIWENEVAL_GUARDRAIL_VIOLATION'
  | 'LIWENEVAL_CHAOS'
  | 'LIWENEVAL_INVALID_ARGUMENT'

export class LiwenEvalError extends Error {
  readonly code: LiwenEvalErrorCode
  readonly details?: unknown

  constructor(
    message: string,
    code: LiwenEvalErrorCode,
    options?: { cause?: unknown; details?: unknown },
  ) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'LiwenEvalError'
    this.code = code
    this.details = options?.details
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')
}

export function describeError(err: unknown): string {
  if (err instanceof LiwenEvalError) return `[${err.code}] ${err.message}`
  if (err instanceof Error) return err.message
  return String(err)
}
