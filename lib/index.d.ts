/**
 * Root entry of the `liweneval-dsh` bundle.
 *
 * Re-exports types, error taxonomy, config schemas, path guard, kernel loader,
 * and `LiwenEvalService` with zero side effects on import.
 *
 * @module liweneval-dsh
 */
import { A as GradeResult, B as ReportFormatName, C as ChaosSimulateResult, D as DiffGranularityName, E as Diagnostic, F as MonitorHandle, G as ToolStatusObject, H as StatsFullInput, I as MonitorStatusEntry, J as TraceEvent, K as Trace, L as ProofNode, M as GraderViolation, N as GuardMode, O as EvalVerdict, P as LiwenEvalServiceApi, Q as VerifyResult, R as RedactionConfigInput, S as ChaosSimulateInput, T as DenialRecord, U as StatsFullResult, V as SessionSummary, W as TaskCluster, X as TraceSummary, Y as TraceFormatName, Z as VerifyOptions, _ as resolveServiceConfig, a as GuardConfig, b as ChaosCall, c as PromptConfigSchema, d as ToolsConfig, f as ToolsConfigSchema, g as resolvePromptConfig, h as resolveGuardConfig, i as CommandsConfigSchema, j as GraderResult, k as GradeOptions, l as ServiceConfig, m as resolveCommandsConfig, n as ChaosHookConfigSchema, o as GuardConfigSchema, p as resolveChaosHookConfig, q as TraceDiff, r as CommandsConfig, s as PromptConfig, t as ChaosHookConfig, u as ServiceConfigSchema, v as resolveToolsConfig, w as CheckSpecResult, x as ChaosPresetInfo, y as BuiltinPolicyInfo, z as RenderReportInput } from "./config-b49b6ef4.js";
import { n as LiwenEvalService, o as KERNEL_EXPORTS, s as loadKernelModule } from "./service-e56b1f41.js";
/**
 * Domain error taxonomy for `liweneval-dsh`.
 *
 * @module liweneval-dsh/errors
 */
export type LiwenEvalErrorCode = 'LIWENEVAL_KERNEL_UNAVAILABLE' | 'LIWENEVAL_KERNEL_ERROR' | 'LIWENEVAL_COMPILE_ERROR' | 'LIWENEVAL_TRACE_INVALID' | 'LIWENEVAL_POLICY_NOT_FOUND' | 'LIWENEVAL_WORKSPACE_REQUIRED' | 'LIWENEVAL_PATH_OUTSIDE_WORKSPACE' | 'LIWENEVAL_FILE_TOO_LARGE' | 'LIWENEVAL_GUARDRAIL_VIOLATION' | 'LIWENEVAL_CHAOS' | 'LIWENEVAL_INVALID_ARGUMENT';
export declare class LiwenEvalError extends Error {
  readonly code: LiwenEvalErrorCode;
  readonly details?: unknown;
  constructor(message: string, code: LiwenEvalErrorCode, options?: {
    cause?: unknown;
    details?: unknown;
  });
}
export declare function isAbortError(err: unknown): boolean;
export declare function describeError(err: unknown): string;
/**
 * Workspace path sandbox blocking lexical traversal and symlink escapes.
 *
 * @module liweneval-dsh/path-guard
 */
interface ValidatedWorkspacePath {
  absolutePath: string;
  normalizedRelativePath: string;
}
export declare function canonicalizeWorkspaceRoot(root: string): Promise<string>;
export declare function validateWorkspaceRelativePath(workspaceRoot: string, relativePath: string): Promise<ValidatedWorkspacePath>;
export declare function tryNormalizeRelativePath(relativePath: unknown): string | undefined;
export declare function loadBuiltinPolicies(): readonly BuiltinPolicyInfo[];
interface RecorderOptions {
  maxSessions: number;
  maxEventsPerSession: number;
  maxFieldChars: number;
  redactSecrets: boolean;
  defaultPolicies: readonly string[];
  toolAliases: Readonly<Record<string, string>>;
  redactFn: (text: string) => string;
}
export declare class SessionRecorder {
  private readonly opts;
  private readonly sessions;
  constructor(opts: RecorderOptions);
  private touchSession;
  private applyAlias;
  private sanitizeText;
  private sanitizeJson;
  private nextTimestamp;
  private pushEvent;
  /**
   * Convert one DSH `session/event` record into zero or more canonical TraceEvents.
   */
  recordEvent(sessionKey: string, rawEvent: unknown): TraceEvent[];
  /**
   * Build a speculative, non-mutating `ToolCall` TraceEvent aligned to the next `seq`.
   */
  proposeToolCallEvent(sessionKey: string, toolName: string, args: unknown, callId?: string): TraceEvent;
  recordDenial(sessionKey: string, record: DenialRecord, maxHistory?: number): void;
  getDenials(sessionKey: string): readonly DenialRecord[];
  getTrace(sessionKey: string): Trace | undefined;
  getSummary(sessionKey: string, fallbackMode?: GuardMode): SessionSummary | undefined;
  getPolicies(sessionKey: string): readonly string[];
  setPolicies(sessionKey: string, policies: string[]): void;
  getGuardMode(sessionKey: string, fallback: GuardMode): GuardMode;
  setGuardMode(sessionKey: string, mode: GuardMode): void;
  reset(sessionKey: string): void;
  listSummaries(fallbackMode?: GuardMode): readonly SessionSummary[];
}
export declare const PACKAGE_NAME = "liweneval-dsh";
export declare const PACKAGE_VERSION = "0.1.0";
export declare const SERVICE_KEY = "liweneval";
export declare const BUNDLE_ROW_IDS: {
  readonly service: "liweneval-engine";
  readonly guard: "liweneval-guard";
  readonly tools: "liweneval-tools";
  readonly commands: "liweneval-commands";
  readonly prompt: "liweneval-prompt";
  readonly skill: "liweneval-skill";
  readonly chaosHook: "liweneval-chaos-hook";
};
export { BuiltinPolicyInfo, ChaosCall, ChaosHookConfig, ChaosHookConfigSchema, ChaosPresetInfo, ChaosSimulateInput, ChaosSimulateResult, CheckSpecResult, CommandsConfig, CommandsConfigSchema, DenialRecord, Diagnostic, DiffGranularityName, EvalVerdict, GradeOptions, GradeResult, GraderResult, GraderViolation, GuardConfig, GuardConfigSchema, GuardMode, KERNEL_EXPORTS, LiwenEvalService, LiwenEvalServiceApi, MonitorHandle, MonitorStatusEntry, PromptConfig, PromptConfigSchema, ProofNode, RedactionConfigInput, RenderReportInput, ReportFormatName, ServiceConfig, ServiceConfigSchema, SessionSummary, StatsFullInput, StatsFullResult, TaskCluster, ToolStatusObject, ToolsConfig, ToolsConfigSchema, Trace, TraceDiff, TraceEvent, TraceFormatName, TraceSummary, VerifyOptions, VerifyResult, loadKernelModule, resolveChaosHookConfig, resolveCommandsConfig, resolveGuardConfig, resolvePromptConfig, resolveServiceConfig, resolveToolsConfig };
//# sourceMappingURL=index.d.ts.map