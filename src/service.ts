/**
 * `liweneval-dsh/service` — Cordis service exposing the LIWENEVAL engine,
 * stateful RV-LTLf monitor factory, policy packs, and live session recorder.
 *
 * @module liweneval-dsh/service
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import {
  loadKernelModule,
  parseEnvelope,
  unwrapEnvelope,
  type LiwenEvalKernel,
} from './backends/moonbit-js.js'
import { resolveServiceConfig, ServiceConfigSchema, type ServiceConfig } from './config.js'
import type Schema from '@deepseek-ai/schemastery'
import { LiwenEvalError } from './errors.js'
import { loadBuiltinPolicies } from './policies.js'
import { SessionRecorder } from './recorder.js'
import type {
  BuiltinPolicyInfo,
  ChaosPresetInfo,
  ChaosSimulateInput,
  ChaosSimulateResult,
  CheckSpecResult,
  DenialRecord,
  DiffGranularityName,
  EvalVerdict,
  GradeOptions,
  GradeResult,
  GuardMode,
  LiwenEvalServiceApi,
  MonitorHandle,
  MonitorStatusEntry,
  RedactionConfigInput,
  RenderReportInput,
  SessionSummary,
  StatsFullInput,
  StatsFullResult,
  Trace,
  TraceDiff,
  TraceEvent,
  TraceFormatName,
  VerifyOptions,
  VerifyResult,
} from './types.js'

export const name = 'liweneval-service'
export const inject: string[] = []
export const Config: Schema<ServiceConfig> = ServiceConfigSchema

export default class LiwenEvalService extends Service implements LiwenEvalServiceApi {
  readonly version: string
  readonly kernelApiVersion: number
  readonly capabilities: readonly string[]
  readonly defaultPolicies: readonly string[]
  readonly maxFileBytes = 4 * 1024 * 1024
  readonly toolAliases: Readonly<Record<string, string>>
  readonly redactSecrets: boolean

  private readonly kernel: LiwenEvalKernel
  private readonly recorder: SessionRecorder
  private readonly builtinMap = new Map<string, BuiltinPolicyInfo>()
  private readonly customPolicies = new Map<string, Map<string, string>>()
  private readonly liveMonitors = new Set<MonitorHandle>()

  constructor(ctx: Context, config?: Partial<ServiceConfig>, preloadedKernel?: LiwenEvalKernel) {
    super(ctx, 'liweneval')
    const resolved = resolveServiceConfig(config)
    this.defaultPolicies = resolved.defaultPolicies
    this.toolAliases = resolved.toolAliases
    this.redactSecrets = resolved.redactSecrets

    if (preloadedKernel === undefined) {
      throw new LiwenEvalError(
        'LiwenEvalService must be initialized via apply(ctx, config) or given a preloaded kernel',
        'LIWENEVAL_KERNEL_UNAVAILABLE',
      )
    }
    this.kernel = preloadedKernel

    const ver = unwrapEnvelope<{
      engine_version: string
      kernel_api_version: number
      capabilities: string[]
    }>(this.kernel.liweneval_version(), 'liweneval_version')
    this.version = ver.engine_version
    this.kernelApiVersion = ver.kernel_api_version
    this.capabilities = ver.capabilities

    for (const p of loadBuiltinPolicies()) {
      this.builtinMap.set(p.name, p)
    }

    this.recorder = new SessionRecorder({
      maxSessions: resolved.maxSessions,
      maxEventsPerSession: resolved.maxEventsPerSession,
      maxFieldChars: resolved.maxFieldChars,
      redactSecrets: resolved.redactSecrets,
      defaultPolicies: resolved.defaultPolicies,
      toolAliases: resolved.toolAliases,
      redactFn: (text) => this.redactText(text),
    })

    ctx.effect(() => () => {
      for (const m of this.liveMonitors) {
        try {
          m.dispose()
        } catch {
          // ignore during HMR teardown
        }
      }
      this.liveMonitors.clear()
      this.customPolicies.clear()
    })
  }

  listBuiltinPolicies(): readonly BuiltinPolicyInfo[] {
    return [...this.builtinMap.values()]
  }

  getBuiltinPolicy(policyName: string): string | undefined {
    return this.builtinMap.get(policyName)?.source
  }

  registerCustomPolicy(sessionKey: string, policyName: string, source: string): CheckSpecResult {
    const check = this.checkSpec(source)
    if (!check.ok) return check
    let map = this.customPolicies.get(sessionKey)
    if (map === undefined) {
      map = new Map()
      this.customPolicies.set(sessionKey, map)
    }
    map.set(policyName, source)
    return check
  }

  resolvePolicySource(
    sessionKey: string,
    nameOrSource: string,
  ): { name: string; source: string } {
    const trimmed = nameOrSource.trim()
    const custom = this.customPolicies.get(sessionKey)?.get(trimmed)
    if (custom !== undefined) return { name: trimmed, source: custom }
    const builtin = this.builtinMap.get(trimmed)
    if (builtin !== undefined) return { name: builtin.name, source: builtin.source }
    if (trimmed.includes('pack ') && trimmed.includes('rule ')) {
      return { name: 'inline', source: trimmed }
    }
    throw new LiwenEvalError(
      `Unknown policy "${trimmed}". Built-in policies: ${[...this.builtinMap.keys()].join(', ')}`,
      'LIWENEVAL_POLICY_NOT_FOUND',
    )
  }

  checkSpec(specSrc: string): CheckSpecResult {
    const env = parseEnvelope<{
      pack_name: string
      rule_count: number
      rules: string[]
      warnings: CheckSpecResult['warnings']
      formatted_warnings: string[]
    }>(this.kernel.liweneval_check_spec(specSrc), 'liweneval_check_spec')
    if (env.ok && env.data) {
      return {
        ok: true,
        pack_name: env.data.pack_name,
        rule_count: env.data.rule_count,
        rules: env.data.rules,
        warnings: env.data.warnings ?? [],
        formatted_warnings: env.data.formatted_warnings ?? [],
        diagnostics: [],
      }
    }
    return {
      ok: false,
      warnings: [],
      diagnostics: env.error?.diagnostics ?? [],
      formatted: env.error?.formatted ?? [],
      message: env.error?.message ?? 'Compilation failed',
    }
  }

  verifyTrace(specSrc: string, trace: Trace, opts?: VerifyOptions): VerifyResult {
    const payload = {
      spec_src: specSrc,
      trace,
      options: {
        ...(opts?.fuel === undefined ? {} : { fuel: opts.fuel }),
        ...(opts?.explainPass === undefined ? {} : { explain_pass: opts.explainPass }),
      },
    }
    const data = unwrapEnvelope<{ verdicts: EvalVerdict[] }>(
      this.kernel.liweneval_verify(JSON.stringify(payload)),
      'liweneval_verify',
    )
    const failed = data.verdicts.filter((v) => !v.passed).map((v) => v.rule_name)
    return {
      passed: failed.length === 0,
      failed_rules: failed,
      verdicts: data.verdicts,
    }
  }

  gradeTrace(trace: Trace, opts?: GradeOptions): GradeResult {
    const payload = { trace, graders: opts ?? {} }
    return unwrapEnvelope<GradeResult>(
      this.kernel.liweneval_grade_trace(JSON.stringify(payload)),
      'liweneval_grade_trace',
    )
  }

  diffTraces(
    baseline: Trace,
    candidate: Trace,
    granularity: DiffGranularityName = 'ExactArgs',
  ): TraceDiff {
    return unwrapEnvelope<TraceDiff>(
      this.kernel.liweneval_diff(JSON.stringify({ baseline, candidate, granularity })),
      'liweneval_diff',
    )
  }

  compareStats(input: StatsFullInput): StatsFullResult {
    return unwrapEnvelope<StatsFullResult>(
      this.kernel.liweneval_stats_full(JSON.stringify(input)),
      'liweneval_stats_full',
    )
  }

  simulateChaos(input: ChaosSimulateInput): ChaosSimulateResult {
    return unwrapEnvelope<ChaosSimulateResult>(
      this.kernel.liweneval_chaos_simulate(JSON.stringify(input)),
      'liweneval_chaos_simulate',
    )
  }

  listChaosPresets(): readonly ChaosPresetInfo[] {
    const data = unwrapEnvelope<{ presets: ChaosPresetInfo[] }>(
      this.kernel.liweneval_chaos_presets(),
      'liweneval_chaos_presets',
    )
    return data.presets
  }

  applyChaosFault(fault: unknown, output: unknown): unknown {
    const data = unwrapEnvelope<{ output: unknown }>(
      this.kernel.liweneval_chaos_apply(JSON.stringify({ fault, output })),
      'liweneval_chaos_apply',
    )
    return data.output
  }

  importTrace(raw: string, format: TraceFormatName = 'auto', jsonl = false): Trace[] {
    const data = unwrapEnvelope<{ count: number; traces: Trace[] }>(
      this.kernel.liweneval_import_trace(JSON.stringify({ raw, format, jsonl })),
      'liweneval_import_trace',
    )
    return data.traces
  }

  canonicalizeTrace(trace: Trace, config?: RedactionConfigInput): Trace {
    const data = unwrapEnvelope<{ trace: Trace }>(
      this.kernel.liweneval_canonicalize_trace(
        JSON.stringify({
          trace,
          ...(config === undefined ? {} : { config }),
        }),
      ),
      'liweneval_canonicalize_trace',
    )
    return data.trace
  }

  redactText(text: string): string {
    const data = unwrapEnvelope<{ text: string }>(
      this.kernel.liweneval_redact_text(text),
      'liweneval_redact_text',
    )
    return data.text
  }

  renderReport(input: RenderReportInput): string {
    const data = unwrapEnvelope<{ content: string }>(
      this.kernel.liweneval_render_report(JSON.stringify(input)),
      'liweneval_render_report',
    )
    return data.content
  }

  createMonitor(specSrc: string): MonitorHandle {
    const created = unwrapEnvelope<{
      handle: number
      pack_name: string
      rule_count: number
      rules: string[]
    }>(this.kernel.liweneval_monitor_create(specSrc), 'liweneval_monitor_create')
    let disposed = false
    const kernel = this.kernel
    const monitorSet = this.liveMonitors

    const ensureAlive = (): number => {
      if (disposed) {
        throw new LiwenEvalError(
          'Monitor handle has already been disposed',
          'LIWENEVAL_KERNEL_ERROR',
        )
      }
      return created.handle
    }

    const handle: MonitorHandle = {
      handle: created.handle,
      packName: created.pack_name,
      rules: created.rules,
      feed(event: TraceEvent) {
        const h = ensureAlive()
        return unwrapEnvelope<{
          event_count: number
          any_violated: boolean
          statuses: MonitorStatusEntry[]
        }>(kernel.liweneval_monitor_feed(h, JSON.stringify(event)), 'liweneval_monitor_feed')
      },
      probe(proposedEvent: TraceEvent) {
        const h = ensureAlive()
        return unwrapEnvelope<{
          would_violate: boolean
          violations: EvalVerdict[]
          statuses: MonitorStatusEntry[]
        }>(
          kernel.liweneval_monitor_probe(h, JSON.stringify(proposedEvent)),
          'liweneval_monitor_probe',
        )
      },
      finish() {
        const h = ensureAlive()
        return unwrapEnvelope<{ event_count: number; verdicts: EvalVerdict[] }>(
          kernel.liweneval_monitor_finish(h),
          'liweneval_monitor_finish',
        )
      },
      dispose() {
        if (disposed) return
        disposed = true
        monitorSet.delete(handle)
        try {
          kernel.liweneval_monitor_destroy(created.handle)
        } catch {
          // ignore on dispose
        }
      },
    }
    this.liveMonitors.add(handle)
    return handle
  }

  recordSessionEvent(sessionKey: string, event: unknown): TraceEvent[] {
    return this.recorder.recordEvent(sessionKey, event)
  }

  proposeToolCallEvent(
    sessionKey: string,
    toolName: string,
    args: unknown,
    callId?: string,
  ): TraceEvent {
    return this.recorder.proposeToolCallEvent(sessionKey, toolName, args, callId)
  }

  recordDenial(sessionKey: string, record: DenialRecord): void {
    this.recorder.recordDenial(sessionKey, record)
  }

  getDenials(sessionKey: string): readonly DenialRecord[] {
    return this.recorder.getDenials(sessionKey)
  }

  getSessionTrace(sessionKey: string): Trace | undefined {
    return this.recorder.getTrace(sessionKey)
  }

  getSessionSummary(sessionKey: string): SessionSummary | undefined {
    return this.recorder.getSummary(sessionKey)
  }

  getSessionPolicies(sessionKey: string): readonly string[] {
    return this.recorder.getPolicies(sessionKey)
  }

  setSessionPolicies(sessionKey: string, policyNames: string[]): void {
    this.recorder.setPolicies(sessionKey, policyNames)
  }

  getSessionGuardMode(sessionKey: string, fallback: GuardMode): GuardMode {
    return this.recorder.getGuardMode(sessionKey, fallback)
  }

  setSessionGuardMode(sessionKey: string, mode: GuardMode): void {
    this.recorder.setGuardMode(sessionKey, mode)
  }

  resetSession(sessionKey: string): void {
    this.recorder.reset(sessionKey)
    this.customPolicies.delete(sessionKey)
  }

  listSessions(): readonly SessionSummary[] {
    return this.recorder.listSummaries()
  }
}

/**
 * Cordis async plugin entry point (loads the precompiled MoonBit ESM kernel once).
 */
export async function apply(ctx: Context, config?: Partial<ServiceConfig>): Promise<void> {
  const kernel = await loadKernelModule()
  new LiwenEvalService(ctx, config, kernel)
}
