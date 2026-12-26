/**
 * In-process MoonBit ESM kernel adapter (`runtime/liweneval-kernel.mjs`).
 *
 * @module liweneval-dsh/backends/moonbit-js
 */

import { LiwenEvalError } from '../errors.js'
import type { Diagnostic } from '../types.js'

export interface KernelEnvelope<T = unknown> {
  schema_version: number
  ok: boolean
  data?: T
  error?: {
    kind: string
    message: string
    diagnostics?: Diagnostic[]
    formatted?: string[]
  }
}

export interface LiwenEvalKernel {
  liweneval_version(): string
  liweneval_check_spec(specSrc: string): string
  liweneval_verify(reqJson: string): string
  liweneval_diff(reqJson: string): string
  liweneval_compare_stats(reqJson: string): string
  liweneval_chaos_simulate(reqJson: string): string
  liweneval_monitor_create(specSrc: string): string
  liweneval_monitor_feed(handle: number, eventJson: string): string
  liweneval_monitor_probe(handle: number, eventJson: string): string
  liweneval_monitor_finish(handle: number): string
  liweneval_monitor_destroy(handle: number): string
  liweneval_import_trace(reqJson: string): string
  liweneval_redact_text(text: string): string
  liweneval_canonicalize_trace(reqJson: string): string
  liweneval_grade_trace(reqJson: string): string
  liweneval_stats_full(reqJson: string): string
  liweneval_render_report(reqJson: string): string
  liweneval_chaos_apply(reqJson: string): string
  liweneval_chaos_presets(): string
}

export const KERNEL_EXPORTS: readonly (keyof LiwenEvalKernel)[] = [
  'liweneval_version',
  'liweneval_check_spec',
  'liweneval_verify',
  'liweneval_diff',
  'liweneval_compare_stats',
  'liweneval_chaos_simulate',
  'liweneval_monitor_create',
  'liweneval_monitor_feed',
  'liweneval_monitor_probe',
  'liweneval_monitor_finish',
  'liweneval_monitor_destroy',
  'liweneval_import_trace',
  'liweneval_redact_text',
  'liweneval_canonicalize_trace',
  'liweneval_grade_trace',
  'liweneval_stats_full',
  'liweneval_render_report',
  'liweneval_chaos_apply',
  'liweneval_chaos_presets',
]

let cachedPromise: Promise<LiwenEvalKernel> | undefined

export async function loadKernelModule(): Promise<LiwenEvalKernel> {
  cachedPromise ??= loadOnce().catch((err: unknown) => {
    cachedPromise = undefined
    throw err
  })
  return cachedPromise
}

async function loadOnce(): Promise<LiwenEvalKernel> {
  const candidates = [
    '../runtime/liweneval-kernel.mjs',
    '../../runtime/liweneval-kernel.mjs',
  ]
  let lastErr: unknown
  for (const rel of candidates) {
    const url = new URL(rel, import.meta.url)
    try {
      const mod: unknown = await import(url.href)
      if (isKernel(mod)) return mod
      lastErr = new Error(`kernel module at ${url.href} is missing required exports`)
    } catch (err) {
      lastErr = err
    }
  }
  throw new LiwenEvalError(
    'Unable to load runtime/liweneval-kernel.mjs; run scripts/build-kernel.sh',
    'LIWENEVAL_KERNEL_UNAVAILABLE',
    { cause: lastErr },
  )
}

function isKernel(value: unknown): value is LiwenEvalKernel {
  if (typeof value !== 'object' || value === null) return false
  const rec = value as Record<string, unknown>
  return KERNEL_EXPORTS.every((name) => typeof rec[name] === 'function')
}

export function parseEnvelope<T>(raw: string, operation: string): KernelEnvelope<T> {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    throw new LiwenEvalError(
      `Malformed JSON returned by kernel during ${operation}`,
      'LIWENEVAL_KERNEL_ERROR',
      { cause: err },
    )
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new LiwenEvalError(
      `Non-object envelope returned by kernel during ${operation}`,
      'LIWENEVAL_KERNEL_ERROR',
    )
  }
  return parsed as KernelEnvelope<T>
}

export function unwrapEnvelope<T>(raw: string, operation: string): T {
  const env = parseEnvelope<T>(raw, operation)
  if (!env.ok) {
    const kind = env.error?.kind ?? 'KernelError'
    const msg = env.error?.message ?? 'unknown error'
    const code =
      kind === 'CompileError'
        ? 'LIWENEVAL_COMPILE_ERROR'
        : kind === 'TraceDecodeError' || kind === 'TraceError' || kind === 'TraceImportError' || kind === 'EventDecodeError'
          ? 'LIWENEVAL_TRACE_INVALID'
          : kind === 'ChaosError' || kind === 'InvalidPreset'
            ? 'LIWENEVAL_CHAOS'
            : 'LIWENEVAL_KERNEL_ERROR'
    throw new LiwenEvalError(`${operation}: ${kind}: ${msg}`, code, {
      details: env.error,
    })
  }
  return env.data as T
}
