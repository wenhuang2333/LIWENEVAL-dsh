/**
 * `liweneval-dsh/prompt` — KV-cache-stable static guidance section.
 *
 * Registered with `interpolate: false` and zero volatile state so provider
 * prefix caching stays byte-identical across turns.
 *
 * @module liweneval-dsh/prompt
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-system-prompt'
import { PromptConfigSchema, resolvePromptConfig, type PromptConfig } from './config.js'

export const name = 'liweneval-prompt'
export const inject = ['systemPrompt']
export const Config = PromptConfigSchema

export const GUIDANCE_SECTION_NAME = 'liweneval:verification-guidance'

export const STATIC_LIWENEVAL_GUIDANCE = [
  '## Trajectory verification & eval (LIWENEVAL)',
  '',
  'This workspace provides deterministic FO-LTLf+P trajectory verification, RV-LTLf runtime guardrails, MCP chaos simulation, and cluster-aware statistical regression checks.',
  '',
  '1. If a tool call is denied by a `LIWENEVAL guardrail`, read the cited witness steps and satisfy the prerequisite (for example, `read` the file before calling `edit`, or avoid repeating identical failing calls) rather than retrying verbatim.',
  '2. Use `liweneval_check_spec`, `liweneval_verify`, and `liweneval_grade` to audit policies and trajectories; omit `trace_path` to inspect the current session.',
  '3. Use `liweneval_diff` for Patience trajectory comparisons, `liweneval_chaos` for order-invariant MCP fault simulations, and `liweneval_compare` for task-clustered A/B gates.',
].join('\n')

export function apply(ctx: Context, config?: Partial<PromptConfig>): void {
  const resolved = resolvePromptConfig(config)
  ctx.effect(() =>
    ctx.systemPrompt.section({
      name: GUIDANCE_SECTION_NAME,
      order: resolved.order,
      interpolate: false,
      text: STATIC_LIWENEVAL_GUIDANCE,
    }),
  )
}
