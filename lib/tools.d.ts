/**
 * `liweneval-dsh/tools` — 7 model-facing verification, grading, diff, chaos,
 * statistics, and report tools.
 *
 * @module liweneval-dsh/tools
 */
import { Context } from "@deepseek-ai/cordis";
import { d as ToolsConfig } from "./config-b49b6ef4.js";
export declare const name = "liweneval-tools";
export declare const inject: string[];
export declare const Config: import("@deepseek-ai/schemastery").default<Schemastery.ObjectS<NoInfer<{
  toolTimeoutMs: import("@deepseek-ai/schemastery").default<number, number, "defined">;
  defaultFuel: import("@deepseek-ai/schemastery").default<number, number, "defined">;
  maxOutputChars: import("@deepseek-ai/schemastery").default<number, number, "defined">;
  maxFileBytes: import("@deepseek-ai/schemastery").default<number, number, "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
  toolTimeoutMs: import("@deepseek-ai/schemastery").default<number, number, "defined">;
  defaultFuel: import("@deepseek-ai/schemastery").default<number, number, "defined">;
  maxOutputChars: import("@deepseek-ai/schemastery").default<number, number, "defined">;
  maxFileBytes: import("@deepseek-ai/schemastery").default<number, number, "defined">;
}>>, "plain">;
export declare const TOOL_NAMES: readonly ["liweneval_check_spec", "liweneval_verify", "liweneval_grade", "liweneval_diff", "liweneval_compare", "liweneval_chaos", "liweneval_report"];
export declare function apply(ctx: Context, config?: Partial<ToolsConfig>): void;
//# sourceMappingURL=tools.d.ts.map