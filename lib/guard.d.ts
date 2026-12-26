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
import { Context } from "@deepseek-ai/cordis";
import { a as GuardConfig } from "./config-b49b6ef4.js";
export declare const name = "liweneval-guard";
export declare const inject: string[];
export declare const Config: import("@deepseek-ai/schemastery").default<Schemastery.ObjectS<NoInfer<{
  enabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "defined">;
  enforcement: import("@deepseek-ai/schemastery").default<"off" | "shadow" | "enforce", "off" | "shadow" | "enforce", "defined">;
  policies: import("@deepseek-ai/schemastery").default<string[], string[], "defined">;
  skipTools: import("@deepseek-ai/schemastery").default<string[], string[], "defined">;
  maxDenialHistory: import("@deepseek-ai/schemastery").default<number, number, "defined">;
  maxReasonChars: import("@deepseek-ai/schemastery").default<number, number, "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
  enabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "defined">;
  enforcement: import("@deepseek-ai/schemastery").default<"off" | "shadow" | "enforce", "off" | "shadow" | "enforce", "defined">;
  policies: import("@deepseek-ai/schemastery").default<string[], string[], "defined">;
  skipTools: import("@deepseek-ai/schemastery").default<string[], string[], "defined">;
  maxDenialHistory: import("@deepseek-ai/schemastery").default<number, number, "defined">;
  maxReasonChars: import("@deepseek-ai/schemastery").default<number, number, "defined">;
}>>, "plain">;
export declare function apply(ctx: Context, config?: Partial<GuardConfig>): void;
export declare function sessionKeyOf(session: unknown): string;
//# sourceMappingURL=guard.d.ts.map