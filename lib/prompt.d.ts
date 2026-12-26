/**
 * `liweneval-dsh/prompt` — KV-cache-stable static guidance section.
 *
 * Registered with `interpolate: false` and zero volatile state so provider
 * prefix caching stays byte-identical across turns.
 *
 * @module liweneval-dsh/prompt
 */
import { Context } from "@deepseek-ai/cordis";
import { s as PromptConfig } from "./config-b49b6ef4.js";
export declare const name = "liweneval-prompt";
export declare const inject: string[];
export declare const Config: import("@deepseek-ai/schemastery").default<Schemastery.ObjectS<NoInfer<{
  order: import("@deepseek-ai/schemastery").default<number, number, "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
  order: import("@deepseek-ai/schemastery").default<number, number, "defined">;
}>>, "plain">;
export declare const GUIDANCE_SECTION_NAME = "liweneval:verification-guidance";
export declare const STATIC_LIWENEVAL_GUIDANCE: string;
export declare function apply(ctx: Context, config?: Partial<PromptConfig>): void;
//# sourceMappingURL=prompt.d.ts.map