/**
 * `liweneval-dsh/guard` — live session recorder and RV-LTLf pre-dispatch guardrail.
 *
 * - Listens to `session/event` to build each session's redacted Canonical Trace IR.
 * - Uses `ctx.tools.guard()` (DSH >= 0.2.2 monotonic refusal stage) to perform
 *   non-mutating speculative probes (`liweneval_monitor_probe`) BEFORE dispatch.
 * - Defaults to `enforcement: 'shadow'` (logs would-block evidence, allows calls).
 * - Switch to `'enforce'` (via config or `/eval-policy mode enforce`) to hard-deny
 *   violating calls with a structured proof witness.
 *
 * @module liweneval-dsh/guard
 */

import type { Context } from '@deepseek-ai/cordis'
import type { ToolExecution, ToolGuardDenial } from '@deepseek-ai/dsh-tools'
import { GuardConfigSchema, resolveGuardConfig, type GuardConfig } from './config.js'
import { describeError } from './errors.js'
import type { EvalVerdict, GuardMode, MonitorHandle } from './types.js'

export const name = 'liweneval-guard'
export const inject = ['liweneval', 'tools']
export const Config = GuardConfigSchema

interface CachedMonitors {
  signature: string
  fedCount: number
  handles: { name: string; handle: MonitorHandle }[]
}

export function apply(ctx: Context, config?: Partial<GuardConfig>): void {
  const resolved = resolveGuardConfig(config)
  if (!resolved.enabled) return

  const logger = ctx.logger('liweneval:guard')
  const skipTools = new Set(resolved.skipTools)
  const monitorCache = new Map<string, CachedMonitors>()

  const canGuard = typeof ctx.tools?.guard === 'function'
  if (!canGuard && resolved.enforcement === 'enforce') {
    throw new Error(
      'liweneval-dsh/guard: enforcement "enforce" requires ctx.tools.guard() from DeepSeek Harness >= 0.2.2. ' +
        'Upgrade DSH or set enforcement: shadow.',
    )
  }

  const disposeCached = (sessionKey: string): void => {
    const entry = monitorCache.get(sessionKey)
    if (entry === undefined) return
    monitorCache.delete(sessionKey)
    for (const item of entry.handles) item.handle.dispose()
  }

  const disposeAllCached = (): void => {
    for (const key of [...monitorCache.keys()]) disposeCached(key)
  }

  const effectivePoliciesFor = (sessionKey: string): readonly string[] => {
    const sessionPolicies = ctx.liweneval.getSessionPolicies(sessionKey)
    if (
      resolved.policies.length > 0 &&
      sameStringArray(sessionPolicies, ctx.liweneval.defaultPolicies)
    ) {
      return resolved.policies
    }
    return sessionPolicies
  }

  const syncMonitors = (sessionKey: string): CachedMonitors | undefined => {
    const policyNames = effectivePoliciesFor(sessionKey)
    if (policyNames.length === 0) {
      disposeCached(sessionKey)
      return undefined
    }
    const signature = policyNames.join('\u0000')
    let cached = monitorCache.get(sessionKey)
    const trace = ctx.liweneval.getSessionTrace(sessionKey)
    const events = trace?.events ?? []

    if (
      cached === undefined ||
      cached.signature !== signature ||
      events.length < cached.fedCount
    ) {
      disposeCached(sessionKey)
      const handles: { name: string; handle: MonitorHandle }[] = []
      for (const pName of policyNames) {
        try {
          const { name: resolvedName, source } = ctx.liweneval.resolvePolicySource(
            sessionKey,
            pName,
          )
          handles.push({
            name: resolvedName,
            handle: ctx.liweneval.createMonitor(source),
          })
        } catch (err) {
          logger.warn('failed to compile policy "%s": %s', pName, describeError(err))
        }
      }
      cached = { signature, fedCount: 0, handles }
      monitorCache.set(sessionKey, cached)
    }

    while (cached.fedCount < events.length) {
      const ev = events[cached.fedCount]
      if (ev !== undefined) {
        for (const item of cached.handles) {
          try {
            item.handle.feed(ev)
          } catch (err) {
            logger.warn('monitor feed failed (%s): %s', item.name, describeError(err))
          }
        }
      }
      cached.fedCount += 1
    }

    return cached
  }

  // Record every live session event into Canonical Trace IR.
  ctx.on('session/event', (session: unknown, event: unknown) => {
    const key = sessionKeyOf(session)
    try {
      ctx.liweneval.recordSessionEvent(key, event)
    } catch (err) {
      logger.warn('failed to record session event: %s', describeError(err))
    }
  })

  const checkToolCall = (exec: Readonly<ToolExecution>): ToolGuardDenial | undefined => {
    if (exec?.signal?.aborted === true) return undefined
    const toolName = exec?.name
    if (typeof toolName !== 'string' || skipTools.has(toolName)) return undefined

    const key = sessionKeyOf(exec.agent?.session)
    const mode: GuardMode = ctx.liweneval.getSessionGuardMode(key, resolved.enforcement)
    if (mode === 'off') return undefined

    let cached: CachedMonitors | undefined
    try {
      cached = syncMonitors(key)
    } catch (err) {
      logger.warn('failed to synchronize monitors: %s', describeError(err))
      return undefined
    }
    if (cached === undefined || cached.handles.length === 0) return undefined

    const proposed = ctx.liweneval.proposeToolCallEvent(
      key,
      toolName,
      exec.arguments,
      typeof exec.callId === 'string' ? exec.callId : undefined,
    )

    for (const item of cached.handles) {
      let probe: ReturnType<MonitorHandle['probe']>
      try {
        probe = item.handle.probe(proposed)
      } catch (err) {
        logger.warn('monitor probe failed (%s): %s', item.name, describeError(err))
        continue
      }
      if (!probe.would_violate || probe.violations.length === 0) continue

      const violation = probe.violations[0] as EvalVerdict
      const reason = formatDenialReason(item.name, violation, toolName, resolved.maxReasonChars)
      ctx.liweneval.recordDenial(key, {
        timestampMs: Date.now(),
        mode,
        policyName: item.name,
        ruleName: violation.rule_name,
        severity: violation.severity,
        toolName,
        seq: proposed.seq,
        reason,
      })

      if (mode === 'shadow') {
        logger.warn(
          '[shadow] would deny tool=%s policy=%s rule=%s severity=%s',
          toolName,
          item.name,
          violation.rule_name,
          violation.severity,
        )
        return undefined
      }

      logger.warn(
        '[enforce] denied tool=%s policy=%s rule=%s severity=%s',
        toolName,
        item.name,
        violation.rule_name,
        violation.severity,
      )
      return {
        reason,
        info: {
          name: 'LiwenEvalGuardrailError',
          code: 'LIWENEVAL_GUARDRAIL_VIOLATION',
          reason,
        },
      }
    }
    return undefined
  }

  let disposeGuard: (() => void) | undefined
  if (canGuard) {
    disposeGuard = ctx.tools.guard(checkToolCall)
  } else {
    ctx.on('tools/pre-execute', async (exec, next) => {
      try {
        checkToolCall(exec)
      } catch (err) {
        logger.warn('shadow pre-execute check failed: %s', describeError(err))
      }
      return next()
    })
  }

  ctx.effect(() => () => {
    disposeGuard?.()
    disposeAllCached()
  })
}

export function sessionKeyOf(session: unknown): string {
  if (typeof session === 'string' && session !== '') return session
  if (typeof session === 'object' && session !== null) {
    const rec = session as Record<string, unknown>
    if (typeof rec['id'] === 'string' && rec['id'] !== '') return rec['id']
    if (typeof rec['sessionId'] === 'string' && rec['sessionId'] !== '') return rec['sessionId']
  }
  return 'default'
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i])
}

function formatDenialReason(
  policyName: string,
  verdict: EvalVerdict,
  toolName: string,
  maxChars: number,
): string {
  const steps = verdict.witness_steps.length > 0 ? verdict.witness_steps.join(',') : 'n/a'
  const summary = verdict.proof?.summary ?? 'temporal safety constraint violated'
  const text =
    `LIWENEVAL guardrail [${policyName}::${verdict.rule_name}] (${verdict.severity}) ` +
    `blocked tool "${toolName}". Witness steps: [${steps}]. Reason: ${summary}`
  return text.length > maxChars ? `${text.slice(0, maxChars - 3)}...` : text
}
