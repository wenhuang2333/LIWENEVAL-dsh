/**
 * `liweneval-dsh/commands` — 8 human-facing slash commands running at 0 model tokens.
 *
 * @module liweneval-dsh/commands
 */
import { Context } from "@deepseek-ai/cordis";
import { r as CommandsConfig } from "./config-b49b6ef4.js";
export declare const name = "liweneval-commands";
export declare const inject: string[];
export declare const Config: import("@deepseek-ai/schemastery").default<Schemastery.ObjectS<NoInfer<{
  defaultExportDir: import("@deepseek-ai/schemastery").default<string, string, "defined">;
  defaultExportFormat: import("@deepseek-ai/schemastery").default<"json" | "markdown" | "html" | "sarif" | "junit" | "ansi", "json" | "markdown" | "html" | "sarif" | "junit" | "ansi", "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
  defaultExportDir: import("@deepseek-ai/schemastery").default<string, string, "defined">;
  defaultExportFormat: import("@deepseek-ai/schemastery").default<"json" | "markdown" | "html" | "sarif" | "junit" | "ansi", "json" | "markdown" | "html" | "sarif" | "junit" | "ansi", "defined">;
}>>, "plain">;
export declare function apply(ctx: Context, config?: Partial<CommandsConfig>): void;
//# sourceMappingURL=commands.d.ts.map