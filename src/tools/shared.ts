/**
 * Shared helpers for `liweneval-dsh/tools`.
 *
 * @module liweneval-dsh/tools/shared
 */

import { readFile, stat } from 'node:fs/promises'
import type { Context } from '@deepseek-ai/cordis'
import { ToolArgsError, type ToolRunContext } from '@deepseek-ai/dsh-tools'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-working-directory'
import { LiwenEvalError } from '../errors.js'
import { sessionKeyOf } from '../guard.js'
import { validateWorkspaceRelativePath } from '../path-guard.js'
import type { ProofNode, Trace, TraceFormatName } from '../types.js'

export function textBlock(text: string): ContentBlock[] {
  return [{ type: 'text', text }]
}

export function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars - 18)}\n...[truncated]`
}

export function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

export async function resolveWorkspace(
  ctx: Context,
  exec: Pick<ToolRunContext, 'agent' | 'signal'>,
): Promise<string> {
  if (!exec.agent) {
    throw new LiwenEvalError(
      'This LIWENEVAL tool requires an Agent session workspace.',
      'LIWENEVAL_WORKSPACE_REQUIRED',
    )
  }
  exec.signal.throwIfAborted()
  return ctx.workingDirectory.ensure(exec.agent, exec.signal)
}

export async function readWorkspaceText(
  ctx: Context,
  exec: Pick<ToolRunContext, 'agent' | 'signal'>,
  relativePath: string,
  maxBytes: number,
): Promise<{ text: string; normalizedPath: string }> {
  const root = await resolveWorkspace(ctx, exec)
  const validated = await validateWorkspaceRelativePath(root, relativePath)
  const info = await stat(validated.absolutePath)
  if (!info.isFile()) {
    throw new ToolArgsError([`${relativePath} is not a regular file`])
  }
  if (info.size > maxBytes) {
    throw new LiwenEvalError(
      `File ${validated.normalizedRelativePath} (${info.size} bytes) exceeds maxFileBytes (${maxBytes})`,
      'LIWENEVAL_FILE_TOO_LARGE',
    )
  }
  const text = await readFile(validated.absolutePath, 'utf8')
  return { text, normalizedPath: validated.normalizedRelativePath }
}

export async function loadTraceInput(
  ctx: Context,
  exec: Pick<ToolRunContext, 'agent' | 'signal'>,
  tracePath: unknown,
  format: unknown,
  maxBytes: number,
): Promise<Trace> {
  if (typeof tracePath === 'string' && tracePath.trim() !== '') {
    const { text, normalizedPath } = await readWorkspaceText(ctx, exec, tracePath.trim(), maxBytes)
    const fmt = parseFormatName(format)
    const isJsonl = normalizedPath.toLowerCase().endsWith('.jsonl')
    const traces = ctx.liweneval.importTrace(text, fmt, isJsonl)
    const first = traces[0]
    if (first === undefined) {
      throw new LiwenEvalError(`No trace records found in ${normalizedPath}`, 'LIWENEVAL_TRACE_INVALID')
    }
    return first
  }
  const key = sessionKeyOf(exec.agent?.session)
  const live = ctx.liweneval.getSessionTrace(key)
  if (live === undefined || live.events.length === 0) {
    throw new LiwenEvalError(
      'Current session has no recorded events yet; pass `trace_path` to inspect an offline trace file.',
      'LIWENEVAL_TRACE_INVALID',
    )
  }
  return live
}

export function parseFormatName(raw: unknown): TraceFormatName {
  if (typeof raw !== 'string') return 'auto'
  const lower = raw.trim().toLowerCase()
  switch (lower) {
    case 'native':
    case 'openai':
    case 'anthropic':
    case 'mcp':
    case 'maria':
    case 'otel':
    case 'auto':
      return lower
    default:
      return 'auto'
  }
}

export function formatProofLines(node: ProofNode | undefined, depth = 0, limit = 16): string[] {
  if (node === undefined || limit <= 0) return []
  const out: string[] = []
  const walk = (n: ProofNode, d: number): void => {
    if (out.length >= limit) return
    const pad = '  '.repeat(Math.min(d, 4))
    const mark = n.result ? 'PASS' : 'FAIL'
    out.push(`${pad}- [${mark}] ${n.op} (step ${n.step}): ${n.summary}`)
    for (const child of n.children) {
      if (out.length >= limit) break
      walk(child, d + 1)
    }
  }
  walk(node, depth)
  return out
}
