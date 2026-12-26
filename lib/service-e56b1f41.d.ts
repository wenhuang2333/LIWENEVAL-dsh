import { Context, Service } from "@deepseek-ai/cordis";
import { A as GradeResult, C as ChaosSimulateResult, D as DiffGranularityName, F as MonitorHandle, H as StatsFullInput, J as TraceEvent, K as Trace, N as GuardMode, P as LiwenEvalServiceApi, Q as VerifyResult, R as RedactionConfigInput, S as ChaosSimulateInput, T as DenialRecord, U as StatsFullResult, V as SessionSummary, Y as TraceFormatName, Z as VerifyOptions, k as GradeOptions, l as ServiceConfig, q as TraceDiff, w as CheckSpecResult, x as ChaosPresetInfo, y as BuiltinPolicyInfo, z as RenderReportInput } from "./config-b49b6ef4.js";
import Schema from "@deepseek-ai/schemastery";
interface LiwenEvalKernel {
  liweneval_version(): string;
  liweneval_check_spec(specSrc: string): string;
  liweneval_verify(reqJson: string): string;
  liweneval_diff(reqJson: string): string;
  liweneval_compare_stats(reqJson: string): string;
  liweneval_chaos_simulate(reqJson: string): string;
  liweneval_monitor_create(specSrc: string): string;
  liweneval_monitor_feed(handle: number, eventJson: string): string;
  liweneval_monitor_probe(handle: number, eventJson: string): string;
  liweneval_monitor_finish(handle: number): string;
  liweneval_monitor_destroy(handle: number): string;
  liweneval_import_trace(reqJson: string): string;
  liweneval_redact_text(text: string): string;
  liweneval_canonicalize_trace(reqJson: string): string;
  liweneval_grade_trace(reqJson: string): string;
  liweneval_stats_full(reqJson: string): string;
  liweneval_render_report(reqJson: string): string;
  liweneval_chaos_apply(reqJson: string): string;
  liweneval_chaos_presets(): string;
}
declare const KERNEL_EXPORTS: readonly (keyof LiwenEvalKernel)[];
declare function loadKernelModule(): Promise<LiwenEvalKernel>;
declare const name = "liweneval-service";
declare const inject: string[];
declare const Config: Schema<ServiceConfig>;
declare class LiwenEvalService extends Service implements LiwenEvalServiceApi {
  readonly version: string;
  readonly kernelApiVersion: number;
  readonly capabilities: readonly string[];
  readonly defaultPolicies: readonly string[];
  readonly maxFileBytes: number;
  readonly toolAliases: Readonly<Record<string, string>>;
  readonly redactSecrets: boolean;
  private readonly kernel;
  private readonly recorder;
  private readonly builtinMap;
  private readonly customPolicies;
  private readonly liveMonitors;
  constructor(ctx: Context, config?: Partial<ServiceConfig>, preloadedKernel?: LiwenEvalKernel);
  listBuiltinPolicies(): readonly BuiltinPolicyInfo[];
  getBuiltinPolicy(policyName: string): string | undefined;
  registerCustomPolicy(sessionKey: string, policyName: string, source: string): CheckSpecResult;
  resolvePolicySource(sessionKey: string, nameOrSource: string): {
    name: string;
    source: string;
  };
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
  setSessionPolicies(sessionKey: string, policyNames: string[]): void;
  getSessionGuardMode(sessionKey: string, fallback: GuardMode): GuardMode;
  setSessionGuardMode(sessionKey: string, mode: GuardMode): void;
  resetSession(sessionKey: string): void;
  listSessions(): readonly SessionSummary[];
}
/**
 * Cordis async plugin entry point (loads the precompiled MoonBit ESM kernel once).
 */
declare function apply(ctx: Context, config?: Partial<ServiceConfig>): Promise<void>;
export { name as a, inject as i, LiwenEvalService as n, KERNEL_EXPORTS as o, apply as r, loadKernelModule as s, Config as t };
//# sourceMappingURL=service-e56b1f41.d.ts.map