/**
 * Lossless DSH `session/event` -> LIWENEVAL Canonical Trace IR recorder.
 *
 * Maintains a bounded LRU pool of sessions with strictly monotonic `seq` and
 * `timestamp_ms` (encoded as decimal strings to match MoonBit `Int64` JSON),
 * secret redaction, optional tool-name aliasing, and non-mutating speculative
 * `ToolCall` event synthesis for `ctx.tools.guard()`.
 *
 * @module liweneval-dsh/recorder
 */

import type { DenialRecord, GuardMode, SessionSummary, Trace, TraceEvent, TraceSummary } from './types.js'

export interface RecorderOptions {
  maxSessions: number
  maxEventsPerSession: number
  maxFieldChars: number
  redactSecrets: boolean
  defaultPolicies: readonly string[]
  toolAliases: Readonly<Record<string, string>>
  redactFn: (text: string) => string
}

interface SessionState {
  sessionKey: string
  traceId: string
  model: string
  startedAtMs: number
  lastTimestampMs: number
  nextSeq: number
  events: TraceEvent[]
  callMeta: Map<string, { tool: string; timestampMs: number; spanId: string }>
  truncated: boolean
  toolCallCount: number
  toolErrorCount: number
  chaosFaultCount: number
  llmTurnCount: number
  promptTokens: number
  completionTokens: number
  totalLatencyMs: number
  guardMode?: GuardMode
  activePolicies: string[]
  denials: DenialRecord[]
  shadowDenials: number
  enforcedDenials: number
}

export class SessionRecorder {
  private readonly sessions = new Map<string, SessionState>()

  constructor(private readonly opts: RecorderOptions) {}

  private touchSession(sessionKey: string): SessionState {
    const existing = this.sessions.get(sessionKey)
    if (existing !== undefined) {
      // Refresh LRU insertion order.
      this.sessions.delete(sessionKey)
      this.sessions.set(sessionKey, existing)
      return existing
    }
    const now = Date.now()
    const created: SessionState = {
      sessionKey,
      traceId: `dsh_${sanitizeId(sessionKey)}`,
      model: 'dsh-agent',
      startedAtMs: now,
      lastTimestampMs: 0,
      nextSeq: 0,
      events: [],
      callMeta: new Map(),
      truncated: false,
      toolCallCount: 0,
      toolErrorCount: 0,
      chaosFaultCount: 0,
      llmTurnCount: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalLatencyMs: 0,
      activePolicies: [...this.opts.defaultPolicies],
      denials: [],
      shadowDenials: 0,
      enforcedDenials: 0,
    }
    this.sessions.set(sessionKey, created)
    while (this.sessions.size > this.opts.maxSessions) {
      const oldest = this.sessions.keys().next().value
      if (oldest === undefined) break
      this.sessions.delete(oldest)
    }
    return created
  }

  private applyAlias(toolName: string): string {
    return this.opts.toolAliases[toolName] ?? toolName
  }

  private sanitizeText(text: string): string {
    const clipped =
      text.length > this.opts.maxFieldChars
        ? `${text.slice(0, this.opts.maxFieldChars)}...[truncated]`
        : text
    return this.opts.redactSecrets ? this.opts.redactFn(clipped) : clipped
  }

  private sanitizeJson(value: unknown, depth = 0): unknown {
    if (depth > 8) return '[max-depth]'
    if (typeof value === 'string') return this.sanitizeText(value)
    if (value === null || typeof value === 'boolean') return value
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0
    if (Array.isArray(value)) {
      return value.slice(0, 64).map((item) => this.sanitizeJson(item, depth + 1))
    }
    if (typeof value === 'object') {
      const out: Record<string, unknown> = {}
      let count = 0
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (count >= 64) break
        out[k] = this.sanitizeJson(v, depth + 1)
        count += 1
      }
      return out
    }
    return String(value)
  }

  private nextTimestamp(state: SessionState, eventTime?: unknown): number {
    const raw =
      typeof eventTime === 'number' && Number.isFinite(eventTime)
        ? Math.max(0, Math.trunc(eventTime - state.startedAtMs))
        : Math.max(0, Date.now() - state.startedAtMs)
    const ts = raw >= state.lastTimestampMs ? raw : state.lastTimestampMs
    state.lastTimestampMs = ts
    return ts
  }

  private pushEvent(
    state: SessionState,
    kind: [string, Record<string, unknown>],
    timestampMs: number,
    parentSpanId?: string,
  ): TraceEvent | undefined {
    if (state.events.length >= this.opts.maxEventsPerSession) {
      state.truncated = true
      return undefined
    }
    const seq = state.nextSeq
    state.nextSeq += 1
    const event: TraceEvent = {
      seq,
      timestamp_ms: String(timestampMs),
      span_id: `sp_${seq}`,
      ...(parentSpanId === undefined ? {} : { parent_span_id: parentSpanId }),
      kind,
    }
    state.events.push(event)
    return event
  }

  /**
   * Convert one DSH `session/event` record into zero or more canonical TraceEvents.
   */
  recordEvent(sessionKey: string, rawEvent: unknown): TraceEvent[] {
    if (!isRecord(rawEvent)) return []
    const type = rawEvent['type']
    if (typeof type !== 'string') return []
    const data = isRecord(rawEvent['data']) ? rawEvent['data'] : {}
    const state = this.touchSession(sessionKey)
    const ts = this.nextTimestamp(state, rawEvent['time'])
    const added: TraceEvent[] = []

    switch (type) {
      case 'system/message': {
        const msg = isRecord(data['message']) ? data['message'] : data
        const text = extractText(msg['content'])
        if (text !== '') {
          const ev = this.pushEvent(state, ['SystemPrompt', { content: this.sanitizeText(text) }], ts)
          if (ev) added.push(ev)
        }
        break
      }
      case 'user/message': {
        const text = extractText(data['content'])
        if (text !== '') {
          const ev = this.pushEvent(state, ['UserPrompt', { content: this.sanitizeText(text) }], ts)
          if (ev) added.push(ev)
        }
        break
      }
      case 'assistant/message': {
        const msg = isRecord(data['message']) ? data['message'] : {}
        const text = extractText(msg['content'], 'text')
        const reasoning = extractText(msg['content'], 'reasoning')
        const usage = isRecord(data['usage']) ? data['usage'] : {}
        const promptTokens = readNonNegInt(usage, ['inputTokens', 'promptTokens', 'prompt_tokens'])
        const completionTokens = readNonNegInt(usage, [
          'outputTokens',
          'completionTokens',
          'completion_tokens',
        ])
        const cachedTokens = readNonNegInt(usage, [
          'cacheReadTokens',
          'cachedTokens',
          'cached_tokens',
        ])
        state.llmTurnCount += 1
        state.promptTokens += promptTokens
        state.completionTokens += completionTokens
        const finishReason = data['interrupted'] === true ? 'interrupted' : 'stop'
        const ev = this.pushEvent(
          state,
          [
            'LlmTurn',
            {
              text: this.sanitizeText(text),
              ...(reasoning === '' ? {} : { reasoning: this.sanitizeText(reasoning) }),
              prompt_tokens: promptTokens,
              completion_tokens: completionTokens,
              cached_tokens: cachedTokens,
              cost_usd: 0.0,
              latency_ms: '0',
              finish_reason: finishReason,
            },
          ],
          ts,
        )
        if (ev) added.push(ev)
        break
      }
      case 'tool/call': {
        const callId = typeof data['callId'] === 'string' ? data['callId'] : `call_${state.nextSeq}`
        const rawTool = typeof data['name'] === 'string' ? data['name'] : 'unknown'
        const tool = this.applyAlias(rawTool)
        const args = parseArgsObject(data['arguments'], (s) => this.sanitizeText(s), (v) =>
          this.sanitizeJson(v),
        )
        const ev = this.pushEvent(
          state,
          [
            'ToolCall',
            {
              call_id: callId,
              tool,
              args,
            },
          ],
          ts,
        )
        if (ev) {
          state.toolCallCount += 1
          state.callMeta.set(callId, { tool, timestampMs: ts, spanId: ev.span_id })
          if (state.callMeta.size > 512) {
            const oldest = state.callMeta.keys().next().value
            if (oldest !== undefined) state.callMeta.delete(oldest)
          }
          added.push(ev)
        }
        break
      }
      case 'tool/result': {
        const msg = isRecord(data['message']) ? data['message'] : {}
        const callId = typeof msg['callId'] === 'string' ? msg['callId'] : `call_${state.nextSeq}`
        const meta = state.callMeta.get(callId)
        state.callMeta.delete(callId)
        const rawTool =
          meta?.tool ??
          (typeof msg['name'] === 'string' ? this.applyAlias(msg['name']) : 'unknown')
        const durationMs = meta === undefined ? 0 : Math.max(0, ts - meta.timestampMs)
        const isError = msg['isError'] === true
        const errInfo = isRecord(data['error']) ? data['error'] : undefined
        const errCode = typeof errInfo?.['code'] === 'string' ? errInfo['code'] : ''
        const errReason =
          typeof errInfo?.['reason'] === 'string'
            ? errInfo['reason']
            : extractText(msg['content'])
        let status: unknown = 'Ok'
        if (isError) {
          if (errCode === 'LIWENEVAL_CHAOS') {
            state.chaosFaultCount += 1
            status = [
              'ChaosInjected',
              {
                rule_id: typeof errInfo?.['name'] === 'string' ? errInfo['name'] : 'chaos_hook',
                fault_kind: 'InjectToolError',
                hash_hex: '0000000000000000',
              },
            ]
          } else if (errCode === 'TIMEOUT' || errCode === 'ETIMEDOUT') {
            state.toolErrorCount += 1
            status = ['Timeout', { elapsed_ms: String(durationMs) }]
          } else if (errCode === 'PERMISSION_DENIED' || errCode === 'LIWENEVAL_GUARDRAIL_VIOLATION') {
            state.toolErrorCount += 1
            status = ['PermissionDenied', { reason: this.sanitizeText(errReason || 'denied') }]
          } else {
            state.toolErrorCount += 1
            status = [
              'ToolError',
              { code: null, message: this.sanitizeText(errReason || 'tool error') },
            ]
          }
        }
        const text = this.sanitizeText(extractText(msg['content']))
        const output = buildToolOutput(text, data['meta'], (v) => this.sanitizeJson(v))
        const ev = this.pushEvent(
          state,
          [
            'ToolResult',
            {
              call_id: callId,
              tool: rawTool,
              status,
              output,
              duration_ms: String(durationMs),
            },
          ],
          ts,
          meta?.spanId,
        )
        if (ev) {
          state.totalLatencyMs += durationMs
          added.push(ev)
        }
        break
      }
      case 'turn/end': {
        const reason = isRecord(data['reason']) ? data['reason'] : {}
        const kind = typeof reason['kind'] === 'string' ? reason['kind'] : 'completed'
        const outcome: unknown =
          kind === 'aborted' || kind === 'cancelled' || kind === 'rejected'
            ? ['GracefulAbort', { reason: kind }]
            : kind === 'error' || kind === 'failed'
              ? ['Failed', { reason: kind }]
              : 'Success'
        const ev = this.pushEvent(state, ['AgentFinish', { outcome }], ts)
        if (ev) added.push(ev)
        break
      }
      default:
        break
    }

    return added
  }

  /**
   * Build a speculative, non-mutating `ToolCall` TraceEvent aligned to the next `seq`.
   */
  proposeToolCallEvent(
    sessionKey: string,
    toolName: string,
    args: unknown,
    callId?: string,
  ): TraceEvent {
    const state = this.touchSession(sessionKey)
    const seq = state.nextSeq
    const ts = Math.max(state.lastTimestampMs, Math.max(0, Date.now() - state.startedAtMs))
    const sanitizedArgs =
      typeof args === 'object' && args !== null && !Array.isArray(args)
        ? this.sanitizeJson(args)
        : {}
    return {
      seq,
      timestamp_ms: String(ts),
      span_id: `probe_${seq}`,
      kind: [
        'ToolCall',
        {
          call_id: callId ?? `probe_${seq}`,
          tool: this.applyAlias(toolName),
          args: sanitizedArgs,
        },
      ],
    }
  }

  recordDenial(sessionKey: string, record: DenialRecord, maxHistory = 50): void {
    const state = this.touchSession(sessionKey)
    if (record.mode === 'enforce') state.enforcedDenials += 1
    else if (record.mode === 'shadow') state.shadowDenials += 1
    state.denials.push(record)
    if (state.denials.length > maxHistory) {
      state.denials.splice(0, state.denials.length - maxHistory)
    }
  }

  getDenials(sessionKey: string): readonly DenialRecord[] {
    return this.sessions.get(sessionKey)?.denials ?? []
  }

  getTrace(sessionKey: string): Trace | undefined {
    const state = this.sessions.get(sessionKey)
    if (state === undefined) return undefined
    const summary: TraceSummary = {
      total_steps: state.events.length,
      total_llm_turns: state.llmTurnCount,
      total_tool_calls: state.toolCallCount,
      total_tool_errors: state.toolErrorCount,
      total_chaos_faults: state.chaosFaultCount,
      total_prompt_tokens: state.promptTokens,
      total_completion_tokens: state.completionTokens,
      total_tokens: state.promptTokens + state.completionTokens,
      total_cost_usd: 0.0,
      total_latency_ms: String(state.totalLatencyMs),
    }
    return {
      schema_version: 1,
      trace_id: state.traceId,
      task_id: state.sessionKey,
      trial_index: 0,
      model: state.model,
      agent_version: 'dsh',
      metadata: {
        source: 'liweneval-dsh',
        truncated: state.truncated,
      },
      events: state.events.map((e) => ({ ...e })),
      summary,
    }
  }

  getSummary(sessionKey: string, fallbackMode: GuardMode = 'shadow'): SessionSummary | undefined {
    const state = this.sessions.get(sessionKey)
    if (state === undefined) return undefined
    return {
      sessionKey: state.sessionKey,
      eventCount: state.events.length,
      toolCallCount: state.toolCallCount,
      toolErrorCount: state.toolErrorCount,
      totalTokens: state.promptTokens + state.completionTokens,
      guardMode: state.guardMode ?? fallbackMode,
      activePolicies: [...state.activePolicies],
      shadowDenials: state.shadowDenials,
      enforcedDenials: state.enforcedDenials,
      truncated: state.truncated,
    }
  }

  getPolicies(sessionKey: string): readonly string[] {
    return this.sessions.get(sessionKey)?.activePolicies ?? this.opts.defaultPolicies
  }

  setPolicies(sessionKey: string, policies: string[]): void {
    const state = this.touchSession(sessionKey)
    state.activePolicies = [...policies]
  }

  getGuardMode(sessionKey: string, fallback: GuardMode): GuardMode {
    return this.sessions.get(sessionKey)?.guardMode ?? fallback
  }

  setGuardMode(sessionKey: string, mode: GuardMode): void {
    const state = this.touchSession(sessionKey)
    state.guardMode = mode
  }

  reset(sessionKey: string): void {
    this.sessions.delete(sessionKey)
  }

  listSummaries(fallbackMode: GuardMode = 'shadow'): readonly SessionSummary[] {
    const out: SessionSummary[] = []
    for (const key of this.sessions.keys()) {
      const s = this.getSummary(key, fallbackMode)
      if (s !== undefined) out.push(s)
    }
    return out
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'session'
}

function extractText(content: unknown, blockType?: string): string {
  if (typeof content === 'string') return blockType === undefined || blockType === 'text' ? content : ''
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (typeof block === 'string') {
      if (blockType === undefined || blockType === 'text') parts.push(block)
      continue
    }
    if (!isRecord(block)) continue
    const type = block['type']
    if (blockType !== undefined && type !== blockType) continue
    if (typeof block['text'] === 'string') parts.push(block['text'])
    else if (typeof block['thinking'] === 'string') parts.push(block['thinking'])
  }
  return parts.join('\n')
}

function readNonNegInt(obj: Record<string, unknown>, keys: readonly string[]): number {
  for (const k of keys) {
    const v = obj[k]
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return Math.trunc(v)
  }
  return 0
}

function parseArgsObject(
  rawArgs: unknown,
  sanitizeText: (s: string) => string,
  sanitizeJson: (v: unknown) => unknown,
): Record<string, unknown> {
  if (isRecord(rawArgs)) return sanitizeJson(rawArgs) as Record<string, unknown>
  if (typeof rawArgs === 'string') {
    if (rawArgs.trim() === '') return {}
    try {
      const parsed: unknown = JSON.parse(rawArgs)
      if (isRecord(parsed)) return sanitizeJson(parsed) as Record<string, unknown>
      return { _value: sanitizeJson(parsed) }
    } catch {
      return { _raw: sanitizeText(rawArgs) }
    }
  }
  return {}
}

function buildToolOutput(
  text: string,
  meta: unknown,
  sanitizeJson: (v: unknown) => unknown,
): Record<string, unknown> {
  const out: Record<string, unknown> = { text }
  if (text.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(text)
      if (isRecord(parsed)) {
        const sanitized = sanitizeJson(parsed) as Record<string, unknown>
        if (sanitized['text'] === undefined) sanitized['text'] = text
        return sanitized
      }
    } catch {
      // keep text wrapper
    }
  }
  if (meta !== undefined && meta !== null) {
    out['meta'] = sanitizeJson(meta)
  }
  return out
}
