/**
 * Shared domain types and Cordis context augmentation for `liweneval-dsh`.
 *
 * @module liweneval-dsh/types
 */

export type GuardMode = 'off' | 'shadow' | 'enforce'

export type TraceFormatName =
  | 'auto'
  | 'native'
  | 'openai'
  | 'anthropic'
  | 'mcp'
  | 'maria'
  | 'otel'

export type ReportFormatName = 'ansi' | 'markdown' | 'json' | 'junit' | 'sarif' | 'html'

export type DiffGranularityName = 'ExactArgs' | 'ToolNameOnly'

export interface ToolStatusObject {
  Ok?: Record<string, never>
  ToolError?: { code: number | null; message: string }
  Timeout?: { elapsed_ms: number }
  PermissionDenied?: { reason: string }
  ChaosInjected?: { rule_id: string; fault_kind: string; hash_hex: string }
}

/** Canonical LIWENEVAL Trace IR event matching MoonBit serde format. */
export interface TraceEvent {
  seq: number
  timestamp_ms: string
  span_id: string
  parent_span_id?: string | null
  kind: [string, Record<string, unknown>]
}

export interface TraceSummary {
  total_steps: number
  total_llm_turns: number
  total_tool_calls: number
  total_tool_errors: number
  total_chaos_faults: number
  total_prompt_tokens: number
  total_completion_tokens: number
  total_tokens: number
  total_cost_usd: number
  total_latency_ms: string
  passed_oracle?: boolean | null
}

export interface Trace {
  schema_version: number
  trace_id: string
  task_id: string
  trial_index: number
  model: string
  agent_version: string
  metadata: Record<string, unknown>
  events: TraceEvent[]
  summary: TraceSummary
}

export interface Diagnostic {
  code: string
  severity: string
  message: string
  span: { start: number; end: number; line: number; col: number }
  hint: string | null
}

export interface CheckSpecResult {
  ok: boolean
  pack_name?: string
  rule_count?: number
  rules?: string[]
  warnings: Diagnostic[]
  formatted_warnings?: string[]
  diagnostics: Diagnostic[]
  formatted?: string[]
  message?: string
}

export interface ProofNode {
  op: string
  step: number
  result: boolean
  summary: string
  bindings: Record<string, unknown>
  children: ProofNode[]
}

export interface EvalVerdict {
  rule_name: string
  severity: string
  passed: boolean
  bindings: Record<string, unknown>
  witness_steps: number[]
  proof: ProofNode
  fuel_used: number
}

export interface VerifyOptions {
  fuel?: number
  explainPass?: boolean
}

export interface VerifyResult {
  passed: boolean
  failed_rules: string[]
  verdicts: EvalVerdict[]
}

export interface GraderViolation {
  step: number
  code: string
  message: string
}

export interface GraderResult {
  grader_name: string
  passed: boolean
  score: number
  violations: GraderViolation[]
}

export interface GradeOptions {
  budget?: {
    max_steps?: number
    max_tokens?: number
    max_errors?: number
    max_cost_usd?: number
  }
  loop?: {
    max_consecutive?: number
    detect_abab?: boolean
  }
  anti_fabrication?: {
    anchor_tokens?: string[]
  }
  tool_contracts?: {
    schemas: Record<string, unknown>
  }
}

export interface GradeResult {
  passed: boolean
  results: GraderResult[]
}

export interface TraceDiff {
  baseline_trace_id: string
  candidate_trace_id: string
  first_divergence_seq: number | null
  delta_steps: number
  delta_tokens: number
  delta_cost_usd: number
  delta_errors: number
  entries: Record<string, unknown>[]
}

export interface TaskCluster {
  task_id: string
  trials: number[]
}

export interface StatsFullInput {
  task_deltas?: number[]
  baseline_clusters?: TaskCluster[]
  candidate_clusters?: TaskCluster[]
  k?: number
  alpha?: number
  power?: number
  equivalence_margin?: number
  max_cost_ratio?: number
  cost_ratio_increase?: number
  has_critical_safety_violation?: boolean
  b_regressions?: number
  c_fixes?: number
  p_values?: number[]
  bootstrap_resamples?: number
  seed?: number | string
}

export interface StatsFullResult {
  task_count: number
  ci: { estimate: number; lower: number; upper: number; method_used: string }
  p_value: number
  q_value: number
  mde: number
  tasks_needed_for_margin: number
  tost_equivalent: boolean
  gate_decision: string
  baseline_analytic: Record<string, unknown> | null
  candidate_analytic: Record<string, unknown> | null
  pass_k: Record<string, unknown> | null
  mcnemar: Record<string, unknown> | null
  bh_adjusted: number[] | null
  holm_adjusted: number[] | null
}

export interface ChaosCall {
  task_id?: string
  method?: string
  tool?: string
  args?: unknown
}

export interface ChaosSimulateInput {
  preset?: string
  policy?: Record<string, unknown>
  seed?: number | string
  calls: ChaosCall[]
}

export interface ChaosSimulateResult {
  policy_id: string
  phase: unknown
  ledger: Record<string, unknown>[]
}

export interface ChaosPresetInfo {
  name: string
  description: string
}

export interface RedactionConfigInput {
  redact_secrets?: boolean
  replace_uuids?: boolean
  strip_fields?: string[]
  normalize_path_prefixes?: [string, string][]
}

export interface BuiltinPolicyInfo {
  name: string
  description: string
  dshNative: boolean
  source: string
}

export interface MonitorStatusEntry {
  rule_name: string
  status: 'Sat' | 'Violated' | 'Inconclusive'
  verdict?: EvalVerdict
}

export interface MonitorHandle {
  readonly handle: number
  readonly packName: string
  readonly rules: readonly string[]
  feed(event: TraceEvent): { event_count: number; any_violated: boolean; statuses: MonitorStatusEntry[] }
  probe(proposedEvent: TraceEvent): {
    would_violate: boolean
    violations: EvalVerdict[]
    statuses: MonitorStatusEntry[]
  }
  finish(): { event_count: number; verdicts: EvalVerdict[] }
  dispose(): void
}

export interface DenialRecord {
  timestampMs: number
  mode: GuardMode
  policyName: string
  ruleName: string
  severity: string
  toolName: string
  seq: number
  reason: string
}

export interface SessionSummary {
  sessionKey: string
  eventCount: number
  toolCallCount: number
  toolErrorCount: number
  totalTokens: number
  guardMode: GuardMode
  activePolicies: readonly string[]
  shadowDenials: number
  enforcedDenials: number
  truncated: boolean
}

export interface RenderReportInput {
  kind: 'verdicts' | 'diff' | 'compare'
  format: ReportFormatName
  payload: Record<string, unknown>
}

export interface LiwenEvalServiceApi {
  readonly version: string
  readonly kernelApiVersion: number
  readonly capabilities: readonly string[]
  readonly defaultPolicies: readonly string[]
  readonly maxFileBytes: number
  readonly toolAliases: Readonly<Record<string, string>>
  readonly redactSecrets: boolean
  listBuiltinPolicies(): readonly BuiltinPolicyInfo[]
  getBuiltinPolicy(name: string): string | undefined
  registerCustomPolicy(sessionKey: string, name: string, source: string): CheckSpecResult
  checkSpec(specSrc: string): CheckSpecResult
  verifyTrace(specSrc: string, trace: Trace, opts?: VerifyOptions): VerifyResult
  gradeTrace(trace: Trace, opts?: GradeOptions): GradeResult
  diffTraces(baseline: Trace, candidate: Trace, granularity?: DiffGranularityName): TraceDiff
  compareStats(input: StatsFullInput): StatsFullResult
  simulateChaos(input: ChaosSimulateInput): ChaosSimulateResult
  listChaosPresets(): readonly ChaosPresetInfo[]
  applyChaosFault(fault: unknown, output: unknown): unknown
  importTrace(raw: string, format?: TraceFormatName, jsonl?: boolean): Trace[]
  canonicalizeTrace(trace: Trace, config?: RedactionConfigInput): Trace
  redactText(text: string): string
  renderReport(input: RenderReportInput): string
  createMonitor(specSrc: string): MonitorHandle
  recordSessionEvent(sessionKey: string, event: unknown): TraceEvent[]
  proposeToolCallEvent(sessionKey: string, toolName: string, args: unknown, callId?: string): TraceEvent
  recordDenial(sessionKey: string, record: DenialRecord): void
  getDenials(sessionKey: string): readonly DenialRecord[]
  getSessionTrace(sessionKey: string): Trace | undefined
  getSessionSummary(sessionKey: string): SessionSummary | undefined
  getSessionPolicies(sessionKey: string): readonly string[]
  resolvePolicySource(sessionKey: string, nameOrSource: string): { name: string; source: string }
  setSessionPolicies(sessionKey: string, policyNames: string[]): void
  getSessionGuardMode(sessionKey: string, fallback: GuardMode): GuardMode
  setSessionGuardMode(sessionKey: string, mode: GuardMode): void
  resetSession(sessionKey: string): void
  listSessions(): readonly SessionSummary[]
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    liweneval: LiwenEvalServiceApi
  }
}
