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
import { Context } from "@deepseek-ai/cordis";
import { t as ChaosHookConfig } from "./config-b49b6ef4.js";
export declare const name = "liweneval-chaos-hook";
export declare const inject: string[];
export declare const Config: import("@deepseek-ai/schemastery").default<Schemastery.ObjectS<NoInfer<{
  enabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "defined">;
  preset: import("@deepseek-ai/schemastery").default<string, string, "defined">;
  seed: import("@deepseek-ai/schemastery").default<number, number, "defined">;
  targetTools: import("@deepseek-ai/schemastery").default<string[], string[], "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
  enabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "defined">;
  preset: import("@deepseek-ai/schemastery").default<string, string, "defined">;
  seed: import("@deepseek-ai/schemastery").default<number, number, "defined">;
  targetTools: import("@deepseek-ai/schemastery").default<string[], string[], "defined">;
}>>, "plain">;
export declare function apply(ctx: Context, config?: Partial<ChaosHookConfig>): void;
//# sourceMappingURL=chaos-hook.d.ts.map