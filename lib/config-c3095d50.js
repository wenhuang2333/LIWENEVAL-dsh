import Schema from "@deepseek-ai/schemastery";
// src/config.ts
/**
* Configuration schemas (`@deepseek-ai/schemastery`) and resolvers.
*
* @module liweneval-dsh/config
*/
const ServiceConfigSchema = Schema.object({
	maxSessions: Schema.number().default(32),
	maxEventsPerSession: Schema.number().default(2e3),
	maxFieldChars: Schema.number().default(8192),
	redactSecrets: Schema.boolean().default(true),
	defaultFuel: Schema.number().default(5e5),
	defaultPolicies: Schema.array(Schema.string()).default(["dsh_workspace_safety_v1", "dsh_loop_and_budget_v1"]),
	toolAliases: Schema.dict(Schema.string()).default({})
});
function resolveServiceConfig(raw) {
	return {
		maxSessions: clampInt(raw?.maxSessions, 1, 512, 32),
		maxEventsPerSession: clampInt(raw?.maxEventsPerSession, 50, 2e4, 2e3),
		maxFieldChars: clampInt(raw?.maxFieldChars, 256, 65536, 8192),
		redactSecrets: raw?.redactSecrets ?? true,
		defaultFuel: clampInt(raw?.defaultFuel, 1e4, 5e6, 5e5),
		defaultPolicies: Array.isArray(raw?.defaultPolicies) && raw.defaultPolicies.length > 0 ? raw.defaultPolicies.filter((s) => typeof s === "string" && s.trim() !== "") : ["dsh_workspace_safety_v1", "dsh_loop_and_budget_v1"],
		toolAliases: raw?.toolAliases && typeof raw.toolAliases === "object" ? Object.fromEntries(Object.entries(raw.toolAliases).filter((entry) => typeof entry[0] === "string" && typeof entry[1] === "string")) : {}
	};
}
const GuardConfigSchema = Schema.object({
	enabled: Schema.boolean().default(true),
	enforcement: Schema.union([
		"off",
		"shadow",
		"enforce"
	]).default("shadow"),
	policies: Schema.array(Schema.string()).default([]),
	skipTools: Schema.array(Schema.string()).default([]),
	maxDenialHistory: Schema.number().default(50),
	maxReasonChars: Schema.number().default(1200)
});
function resolveGuardConfig(raw) {
	const enforcement = raw?.enforcement === "off" || raw?.enforcement === "enforce" || raw?.enforcement === "shadow" ? raw.enforcement : "shadow";
	return {
		enabled: raw?.enabled ?? true,
		enforcement,
		policies: Array.isArray(raw?.policies) ? raw.policies.filter((s) => typeof s === "string" && s.trim() !== "") : [],
		skipTools: Array.isArray(raw?.skipTools) ? raw.skipTools.filter((s) => typeof s === "string" && s.trim() !== "") : [],
		maxDenialHistory: clampInt(raw?.maxDenialHistory, 1, 500, 50),
		maxReasonChars: clampInt(raw?.maxReasonChars, 120, 4096, 1200)
	};
}
const ToolsConfigSchema = Schema.object({
	toolTimeoutMs: Schema.number().default(15e3),
	defaultFuel: Schema.number().default(5e5),
	maxOutputChars: Schema.number().default(16e3),
	maxFileBytes: Schema.number().default(4194304)
});
function resolveToolsConfig(raw) {
	return {
		toolTimeoutMs: clampInt(raw?.toolTimeoutMs, 1e3, 12e4, 15e3),
		defaultFuel: clampInt(raw?.defaultFuel, 1e4, 5e6, 5e5),
		maxOutputChars: clampInt(raw?.maxOutputChars, 1e3, 1e5, 16e3),
		maxFileBytes: clampInt(raw?.maxFileBytes, 4096, 67108864, 4194304)
	};
}
const CommandsConfigSchema = Schema.object({
	defaultExportDir: Schema.string().default(".liweneval"),
	defaultExportFormat: Schema.union([
		"json",
		"markdown",
		"html",
		"sarif",
		"junit",
		"ansi"
	]).default("markdown")
});
function resolveCommandsConfig(raw) {
	const fmt = raw?.defaultExportFormat;
	const defaultExportFormat = fmt === "json" || fmt === "markdown" || fmt === "html" || fmt === "sarif" || fmt === "junit" || fmt === "ansi" ? fmt : "markdown";
	return {
		defaultExportDir: typeof raw?.defaultExportDir === "string" && raw.defaultExportDir.trim() !== "" ? raw.defaultExportDir.trim() : ".liweneval",
		defaultExportFormat
	};
}
const PromptConfigSchema = Schema.object({ order: Schema.number().default(630) });
function resolvePromptConfig(raw) {
	return { order: clampInt(raw?.order, 100, 2e3, 630) };
}
const ChaosHookConfigSchema = Schema.object({
	enabled: Schema.boolean().default(false),
	preset: Schema.string().default("flaky_io"),
	seed: Schema.number().default(42),
	targetTools: Schema.array(Schema.string()).default([])
});
function resolveChaosHookConfig(raw) {
	return {
		enabled: raw?.enabled ?? false,
		preset: typeof raw?.preset === "string" && raw.preset.trim() !== "" ? raw.preset.trim() : "flaky_io",
		seed: clampInt(raw?.seed, 0, 0x7fffffff, 42),
		targetTools: Array.isArray(raw?.targetTools) ? raw.targetTools.filter((s) => typeof s === "string" && s.trim() !== "") : []
	};
}
function clampInt(value, min, max, fallback) {
	if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
	const n = Math.trunc(value);
	if (n < min) return min;
	if (n > max) return max;
	return n;
}
export { ServiceConfigSchema as a, resolveCommandsConfig as c, resolveServiceConfig as d, resolveToolsConfig as f, PromptConfigSchema as i, resolveGuardConfig as l, CommandsConfigSchema as n, ToolsConfigSchema as o, GuardConfigSchema as r, resolveChaosHookConfig as s, ChaosHookConfigSchema as t, resolvePromptConfig as u };

//# sourceMappingURL=config-c3095d50.js.map