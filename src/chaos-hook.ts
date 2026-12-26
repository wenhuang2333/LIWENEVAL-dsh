/**
 * `liweneval-dsh/chaos-hook` — opt-in deterministic tool chaos injector.
 *
 * Disabled by default in `cordis.patch.yml`. When explicitly enabled in an
 * evaluation profile with a non-empty `targetTools` allowlist, it evaluates
 * the LIWENEVAL MCP chaos state machine on matching calls and denies selected
 * calls with `code: 'LIWENEVAL_CHAOS'` so the live session recorder labels them
 * `ChaosInjected` for `mcp_chaos_resilience_v1.ltlf`.
 *
 * @module liweneval-dsh/chaos-hook
 */

import type { Context } from '@deepseek-ai/cordis'
import type { ToolExecution, ToolGuardDenial } from '@deepseek-ai/dsh-tools'
import { ChaosHookConfigSchema, resolveChaosHookConfig, type ChaosHookConfig } from './config.js'
import { describeError } from './errors.js'
import { sessionKeyOf } from './guard.js'

export const name = 'liweneval-chaos-hook'
export const inject = ['liweneval', 'tools']
export const Config = ChaosHookConfigSchema

export function apply(ctx: Context, config?: Partial<ChaosHookConfig>): void {
  const resolved = resolveChaosHookConfig(config)
  if (!resolved.enabled || resolved.targetTools.length === 0) return

  if (typeof ctx.tools?.guard !== 'function') {
    throw new Error('liweneval-dsh/chaos-hook requires ctx.tools.guard() from DSH >= 0.2.2.')
  }

  const logger = ctx.logger('liweneval:chaos')
  const targets = new Set(resolved.targetTools)
  const historyBySession = new Map<
    string,
    { task_id: string; method: string; tool: string; args: unknown }[]
  >()

  const dispose = ctx.tools.guard((exec: Readonly<ToolExecution>): ToolGuardDenial | undefined => {
    if (exec?.signal?.aborted === true) return undefined
    const tool = exec?.name
    if (typeof tool !== 'string' || !targets.has(tool)) return undefined

    const sessionKey = sessionKeyOf(exec.agent?.session)
    let calls = historyBySession.get(sessionKey)
    if (calls === undefined) {
      calls = []
      historyBySession.set(sessionKey, calls)
    }
    calls.push({
      task_id: sessionKey,
      method: 'tools/call',
      tool,
      args: exec.arguments ?? {},
    })

    try {
      const sim = ctx.liweneval.simulateChaos({
        preset: resolved.preset,
        seed: resolved.seed,
        calls,
      })
      const last = sim.ledger[sim.ledger.length - 1]
      const fault = last?.['applied_fault']
      if (fault === undefined || fault === 'PassThrough') return undefined

      const hashHex = typeof last?.['hash_hex'] === 'string' ? last['hash_hex'] : '0000000000000000'
      const ruleId =
        typeof last?.['matched_rule_id'] === 'string' ? last['matched_rule_id'] : resolved.preset
      const reason = `LIWENEVAL deterministic chaos fault (${ruleId}, hash=${hashHex}): ${JSON.stringify(fault)}`
      logger.warn('injected chaos fault on %s (%s)', tool, hashHex)
      return {
        reason,
        info: {
          name: ruleId,
          code: 'LIWENEVAL_CHAOS',
          reason,
        },
      }
    } catch (err) {
      logger.warn('chaos simulation failed: %s', describeError(err))
      return undefined
    }
  })

  ctx.effect(() => () => {
    dispose()
    historyBySession.clear()
  })
}
