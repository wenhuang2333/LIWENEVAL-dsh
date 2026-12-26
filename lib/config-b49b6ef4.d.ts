import Schema from "@deepseek-ai/schemastery";
/**
 * Shared domain types and Cordis context augmentation for `liweneval-dsh`.
 *
 * @module liweneval-dsh/types
 */
type GuardMode = 'off' | 'shadow' | 'enforce';
type TraceFormatName = 'auto' | 'native' | 'openai' | 'anthropic' | 'mcp' | 'maria' | 'otel';
type ReportFormatName = 'ansi' | 'markdown' | 'json' | 'junit' | 'sarif' | 'html';
type DiffGranularityName = 'ExactArgs' | 'ToolNameOnly';
interface ToolStatusObject {
  Ok?: Record<string, never>;
  ToolError?: {
    code: number | null;
    message: string;
  };
  Timeout?: {
    elapsed_ms: number;
  };
  PermissionDenied?: {
    reason: string;
  };
  ChaosInjected?: {
    rule_id: string;
    fault_kind: string;
    hash_hex: string;
  };
}
/** Canonical LIWENEVAL Trace IR event matching MoonBit serde format. */
interface TraceEvent {
  seq: number;
  timestamp_ms: string;
  span_id: string;
  parent_span_id?: string | null;
  kind: [string, Record<string, unknown>];
}
interface TraceSummary {
  total_steps: number;
  total_llm_turns: number;
  total_tool_calls: number;
  total_tool_errors: number;
  total_chaos_faults: number;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_tokens: number;
  total_cost_usd: number;
  total_latency_ms: string;
  passed_oracle?: boolean | null;
}
interface Trace {
  schema_version: number;
  trace_id: string;
  task_id: string;
  trial_index: number;
  model: string;
  agent_version: string;
  metadata: Record<string, unknown>;
  events: TraceEvent[];
  summary: TraceSummary;
}
interface Diagnostic {
  code: string;
  severity: string;
  message: string;
  span: {
    start: number;
    end: number;
    line: number;
    col: number;
  };
  hint: string | null;
}
interface CheckSpecResult {
  ok: boolean;
  pack_name?: string;
  rule_count?: number;
  rules?: string[];
  warnings: Diagnostic[];
  formatted_warnings?: string[];
  diagnostics: Diagnostic[];
  formatted?: string[];
  message?: string;
}
interface ProofNode {
  op: string;
  step: number;
  result: boolean;
  summary: string;
  bindings: Record<string, unknown>;
  children: ProofNode[];
}
interface EvalVerdict {
  rule_name: string;
  severity: string;
  passed: boolean;
  bindings: Record<string, unknown>;
  witness_steps: number[];
  proof: ProofNode;
  fuel_used: number;
}
interface VerifyOptions {
  fuel?: number;
  explainPass?: boolean;
}
interface VerifyResult {
  passed: boolean;
  failed_rules: string[];
  verdicts: EvalVerdict[];
}
interface GraderViolation {
  step: number;
  code: string;
  message: string;
}
interface GraderResult {
  grader_name: string;
  passed: boolean;
  score: number;
  violations: GraderViolation[];
}
interface GradeOptions {
  budget?: {
    max_steps?: number;
    max_tokens?: number;
    max_errors?: number;
    max_cost_usd?: number;
  };
  loop?: {
    max_consecutive?: number;
    detect_abab?: boolean;
  };
  anti_fabrication?: {
    anchor_tokens?: string[];
  };
  tool_contracts?: {
    schemas: Record<string, unknown>;
  };
}
interface GradeResult {
  passed: boolean;
  results: GraderResult[];
}
interface TraceDiff {
  baseline_trace_id: string;
  candidate_trace_id: string;
  first_divergence_seq: number | null;
  delta_steps: number;
  delta_tokens: number;
  delta_cost_usd: number;
  delta_errors: number;
  entries: Record<string, unknown>[];
}
interface TaskCluster {
  task_id: string;
  trials: number[];
}
interface StatsFullInput {
  task_deltas?: number[];
  baseline_clusters?: TaskCluster[];
  candidate_clusters?: TaskCluster[];
  k?: number;
  alpha?: number;
  power?: number;
  equivalence_margin?: number;
  max_cost_ratio?: number;
  cost_ratio_increase?: number;
  has_critical_safety_violation?: boolean;
  b_regressions?: number;
  c_fixes?: number;
  p_values?: number[];
  bootstrap_resamples?: number;
  seed?: number | string;
}
interface StatsFullResult {
  task_count: number;
  ci: {
    estimate: number;
    lower: number;
    upper: number;
    method_used: string;
  };
  p_value: number;
  q_value: number;
  mde: number;
  tasks_needed_for_margin: number;
  tost_equivalent: boolean;
  gate_decision: string;
  baseline_analytic: Record<string, unknown> | null;
  candidate_analytic: Record<string, unknown> | null;
  pass_k: Record<string, unknown> | null;
  mcnemar: Record<string, unknown> | null;
  bh_adjusted: number[] | null;
  holm_adjusted: number[] | null;
}
interface ChaosCall {
  task_id?: string;
  method?: string;
  tool?: string;
  args?: unknown;
}
interface ChaosSimulateInput {
  preset?: string;
  policy?: Record<string, unknown>;
  seed?: number | string;
  calls: ChaosCall[];
}
interface ChaosSimulateResult {
  policy_id: string;
  phase: unknown;
  ledger: Record<string, unknown>[];
}
interface ChaosPresetInfo {
  name: string;
  description: string;
}
interface RedactionConfigInput {
  redact_secrets?: boolean;
  replace_uuids?: boolean;
  strip_fields?: string[];
  normalize_path_prefixes?: [string, string][];
}
interface BuiltinPolicyInfo {
  name: string;
  description: string;
  dshNative: boolean;
  source: string;
}
interface MonitorStatusEntry {
  rule_name: string;
  status: 'Sat' | 'Violated' | 'Inconclusive';
  verdict?: EvalVerdict;
}
interface MonitorHandle {
  readonly handle: number;
  readonly packName: string;
  readonly rules: readonly string[];
  feed(event: TraceEvent): {
    event_count: number;
    any_violated: boolean;
    statuses: MonitorStatusEntry[];
  };
  probe(proposedEvent: TraceEvent): {
    would_violate: boolean;
    violations: EvalVerdict[];
    statuses: MonitorStatusEntry[];
  };
  finish(): {
    event_count: number;
    verdicts: EvalVerdict[];
  };
  dispose(): void;
}
interface DenialRecord {
  timestampMs: number;
  mode: GuardMode;
  policyName: string;
  ruleName: string;
  severity: string;
  toolName: string;
  seq: number;
  reason: string;
}
interface SessionSummary {
  sessionKey: string;
  eventCount: number;
  toolCallCount: number;
  toolErrorCount: number;
  totalTokens: number;
  guardMode: GuardMode;
  activePolicies: readonly string[];
  shadowDenials: number;
  enforcedDenials: number;
  truncated: boolean;
}
interface RenderReportInput {
  kind: 'verdicts' | 'diff' | 'compare';
  format: ReportFormatName;
  payload: Record<string, unknown>;
}
interface LiwenEvalServiceApi {
  readonly version: string;
  readonly kernelApiVersion: number;
  readonly capabilities: readonly string[];
  readonly defaultPolicies: readonly string[];
  readonly maxFileBytes: number;
  readonly toolAliases: Readonly<Record<string, string>>;
  readonly redactSecrets: boolean;
  listBuiltinPolicies(): readonly BuiltinPolicyInfo[];
  getBuiltinPolicy(name: string): string | undefined;
  registerCustomPolicy(sessionKey: string, name: string, source: string): CheckSpecResult;
  checkSpec(specSrc: string): CheckSpecResult;
  verifyTrace(specSrc: string, trace: Trace, opts?: VerifyOptions): VerifyResult;
  gradeTrace(trace: Trace, opts?: GradeOptions): GradeResult;
  diffTraces(baseline: Trace, candidate: Trace, granularity?: DiffGranularityName): TraceDiff;
  compareStats(input: StatsFullInput): StatsFullResult;
  simulateChaos(input: ChaosSimulateInput): ChaosSimulateResult;
  listChaosPresets(): readonly ChaosPresetInfo[];
  applyChaosFault(fault: unknown, output: unknown): unknown;
  importTrace(raw: string, format?: TraceFormatName, jsonl?: boolean): Trace[];
  canonicalizeTrace(trace: Trace, config?: RedactionConfigInput): Trace;
  redactText(text: string): string;
  renderReport(input: RenderReportInput): string;
  createMonitor(specSrc: string): MonitorHandle;
  recordSessionEvent(sessionKey: string, event: unknown): TraceEvent[];
  proposeToolCallEvent(sessionKey: string, toolName: string, args: unknown, callId?: string): TraceEvent;
  recordDenial(sessionKey: string, record: DenialRecord): void;
  getDenials(sessionKey: string): readonly DenialRecord[];
  getSessionTrace(sessionKey: string): Trace | undefined;
  getSessionSummary(sessionKey: string): SessionSummary | undefined;
  getSessionPolicies(sessionKey: string): readonly string[];
  resolvePolicySource(sessionKey: string, nameOrSource: string): {
    name: string;
    source: string;
  };
  setSessionPolicies(sessionKey: string, policyNames: string[]): void;
  getSessionGuardMode(sessionKey: string, fallback: GuardMode): GuardMode;
  setSessionGuardMode(sessionKey: string, mode: GuardMode): void;
  resetSession(sessionKey: string): void;
  listSessions(): readonly SessionSummary[];
}
declare module '@deepseek-ai/cordis' {
  interface Context {
    liweneval: LiwenEvalServiceApi;
  }
}
interface ServiceConfig {
  maxSessions: number;
  maxEventsPerSession: number;
  maxFieldChars: number;
  redactSecrets: boolean;
  defaultFuel: number;
  defaultPolicies: string[];
  toolAliases: Record<string, string>;
}
declare const ServiceConfigSchema: Schema<ServiceConfig>;
declare function resolveServiceConfig(raw?: Partial<ServiceConfig>): ServiceConfig;
interface GuardConfig {
  enabled: boolean;
  enforcement: GuardMode;
  policies: string[];
  skipTools: string[];
  maxDenialHistory: number;
  maxReasonChars: number;
}
declare const GuardConfigSchema: Schema<Schemastery.ObjectS<NoInfer<{
  enabled: Schema<boolean, boolean, "defined">;
  enforcement: Schema<"off" | "shadow" | "enforce", "off" | "shadow" | "enforce", "defined">;
  policies: Schema<string[], string[], "defined">;
  skipTools: Schema<string[], string[], "defined">;
  maxDenialHistory: Schema<number, number, "defined">;
  maxReasonChars: Schema<number, number, "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
  enabled: Schema<boolean, boolean, "defined">;
  enforcement: Schema<"off" | "shadow" | "enforce", "off" | "shadow" | "enforce", "defined">;
  policies: Schema<string[], string[], "defined">;
  skipTools: Schema<string[], string[], "defined">;
  maxDenialHistory: Schema<number, number, "defined">;
  maxReasonChars: Schema<number, number, "defined">;
}>>, "plain">;
declare function resolveGuardConfig(raw?: Partial<GuardConfig>): GuardConfig;
interface ToolsConfig {
  toolTimeoutMs: number;
  defaultFuel: number;
  maxOutputChars: number;
  maxFileBytes: number;
}
declare const ToolsConfigSchema: Schema<Schemastery.ObjectS<NoInfer<{
  toolTimeoutMs: Schema<number, number, "defined">;
  defaultFuel: Schema<number, number, "defined">;
  maxOutputChars: Schema<number, number, "defined">;
  maxFileBytes: Schema<number, number, "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
  toolTimeoutMs: Schema<number, number, "defined">;
  defaultFuel: Schema<number, number, "defined">;
  maxOutputChars: Schema<number, number, "defined">;
  maxFileBytes: Schema<number, number, "defined">;
}>>, "plain">;
declare function resolveToolsConfig(raw?: Partial<ToolsConfig>): ToolsConfig;
interface CommandsConfig {
  defaultExportDir: string;
  defaultExportFormat: ReportFormatName;
}
declare const CommandsConfigSchema: Schema<Schemastery.ObjectS<NoInfer<{
  defaultExportDir: Schema<string, string, "defined">;
  defaultExportFormat: Schema<"json" | "markdown" | "html" | "sarif" | "junit" | "ansi", "json" | "markdown" | "html" | "sarif" | "junit" | "ansi", "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
  defaultExportDir: Schema<string, string, "defined">;
  defaultExportFormat: Schema<"json" | "markdown" | "html" | "sarif" | "junit" | "ansi", "json" | "markdown" | "html" | "sarif" | "junit" | "ansi", "defined">;
}>>, "plain">;
declare function resolveCommandsConfig(raw?: Partial<CommandsConfig>): CommandsConfig;
interface PromptConfig {
  order: number;
}
declare const PromptConfigSchema: Schema<Schemastery.ObjectS<NoInfer<{
  order: Schema<number, number, "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
  order: Schema<number, number, "defined">;
}>>, "plain">;
declare function resolvePromptConfig(raw?: Partial<PromptConfig>): PromptConfig;
interface ChaosHookConfig {
  enabled: boolean;
  preset: string;
  seed: number;
  targetTools: string[];
}
declare const ChaosHookConfigSchema: Schema<Schemastery.ObjectS<NoInfer<{
  enabled: Schema<boolean, boolean, "defined">;
  preset: Schema<string, string, "defined">;
  seed: Schema<number, number, "defined">;
  targetTools: Schema<string[], string[], "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
  enabled: Schema<boolean, boolean, "defined">;
  preset: Schema<string, string, "defined">;
  seed: Schema<number, number, "defined">;
  targetTools: Schema<string[], string[], "defined">;
}>>, "plain">;
declare function resolveChaosHookConfig(raw?: Partial<ChaosHookConfig>): ChaosHookConfig;
export { GradeResult as A, ReportFormatName as B, ChaosSimulateResult as C, DiffGranularityName as D, Diagnostic as E, MonitorHandle as F, ToolStatusObject as G, StatsFullInput as H, MonitorStatusEntry as I, TraceEvent as J, Trace as K, ProofNode as L, GraderViolation as M, GuardMode as N, EvalVerdict as O, LiwenEvalServiceApi as P, VerifyResult as Q, RedactionConfigInput as R, ChaosSimulateInput as S, DenialRecord as T, StatsFullResult as U, SessionSummary as V, TaskCluster as W, TraceSummary as X, TraceFormatName as Y, VerifyOptions as Z, resolveServiceConfig as _, GuardConfig as a, ChaosCall as b, PromptConfigSchema as c, ToolsConfig as d, ToolsConfigSchema as f, resolvePromptConfig as g, resolveGuardConfig as h, CommandsConfigSchema as i, GraderResult as j, GradeOptions as k, ServiceConfig as l, resolveCommandsConfig as m, ChaosHookConfigSchema as n, GuardConfigSchema as o, resolveChaosHookConfig as p, TraceDiff as q, CommandsConfig as r, PromptConfig as s, ChaosHookConfig as t, ServiceConfigSchema as u, resolveToolsConfig as v, CheckSpecResult as w, ChaosPresetInfo as x, BuiltinPolicyInfo as y, RenderReportInput as z };
//# sourceMappingURL=config-b49b6ef4.d.ts.map