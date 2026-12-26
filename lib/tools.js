import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { ToolArgsError, defineTool } from "@deepseek-ai/dsh-tools";
import { f as resolveToolsConfig, o as ToolsConfigSchema } from "./config-c3095d50.js";
import { t as LiwenEvalError } from "./errors-55db69e0.js";
import { sessionKeyOf } from "./guard.js";
import { r as validateWorkspaceRelativePath } from "./path-guard-ad44ac93.js";
// src/tools/shared.ts
/**
* Shared helpers for `liweneval-dsh/tools`.
*
* @module liweneval-dsh/tools/shared
*/
function textBlock(text) {
	return [{
		type: "text",
		text
	}];
}
function truncateText(text, maxChars) {
	if (text.length <= maxChars) return text;
	return `${text.slice(0, maxChars - 18)}\n...[truncated]`;
}
function asRecord(value) {
	if (typeof value === "object" && value !== null && !Array.isArray(value)) return value;
	return {};
}
async function resolveWorkspace(ctx, exec) {
	if (!exec.agent) throw new LiwenEvalError("This LIWENEVAL tool requires an Agent session workspace.", "LIWENEVAL_WORKSPACE_REQUIRED");
	exec.signal.throwIfAborted();
	return ctx.workingDirectory.ensure(exec.agent, exec.signal);
}
async function readWorkspaceText(ctx, exec, relativePath, maxBytes) {
	const root = await resolveWorkspace(ctx, exec);
	const validated = await validateWorkspaceRelativePath(root, relativePath);
	const info = await stat(validated.absolutePath);
	if (!info.isFile()) throw new ToolArgsError([`${relativePath} is not a regular file`]);
	if (info.size > maxBytes) throw new LiwenEvalError(`File ${validated.normalizedRelativePath} (${info.size} bytes) exceeds maxFileBytes (${maxBytes})`, "LIWENEVAL_FILE_TOO_LARGE");
	return {
		text: await readFile(validated.absolutePath, "utf8"),
		normalizedPath: validated.normalizedRelativePath
	};
}
async function loadTraceInput(ctx, exec, tracePath, format, maxBytes) {
	if (typeof tracePath === "string" && tracePath.trim() !== "") {
		const { text, normalizedPath } = await readWorkspaceText(ctx, exec, tracePath.trim(), maxBytes);
		const fmt = parseFormatName(format);
		const isJsonl = normalizedPath.toLowerCase().endsWith(".jsonl");
		const first = ctx.liweneval.importTrace(text, fmt, isJsonl)[0];
		if (first === void 0) throw new LiwenEvalError(`No trace records found in ${normalizedPath}`, "LIWENEVAL_TRACE_INVALID");
		return first;
	}
	const key = sessionKeyOf(exec.agent?.session);
	const live = ctx.liweneval.getSessionTrace(key);
	if (live === void 0 || live.events.length === 0) throw new LiwenEvalError("Current session has no recorded events yet; pass `trace_path` to inspect an offline trace file.", "LIWENEVAL_TRACE_INVALID");
	return live;
}
function parseFormatName(raw) {
	if (typeof raw !== "string") return "auto";
	const lower = raw.trim().toLowerCase();
	switch (lower) {
		case "native":
		case "openai":
		case "anthropic":
		case "mcp":
		case "maria":
		case "otel":
		case "auto": return lower;
		default: return "auto";
	}
}
function formatProofLines(node, depth = 0, limit = 16) {
	if (node === void 0 || limit <= 0) return [];
	const out = [];
	const walk = (n, d) => {
		if (out.length >= limit) return;
		const pad = "  ".repeat(Math.min(d, 4));
		const mark = n.result ? "PASS" : "FAIL";
		out.push(`${pad}- [${mark}] ${n.op} (step ${n.step}): ${n.summary}`);
		for (const child of n.children) {
			if (out.length >= limit) break;
			walk(child, d + 1);
		}
	};
	walk(node, depth);
	return out;
}
// src/tools/index.ts
/**
* `liweneval-dsh/tools` — 7 model-facing verification, grading, diff, chaos,
* statistics, and report tools.
*
* @module liweneval-dsh/tools
*/
const name = "liweneval-tools";
const inject = [
	"liweneval",
	"tools",
	"workingDirectory"
];
const Config = ToolsConfigSchema;
const TOOL_NAMES = [
	"liweneval_check_spec",
	"liweneval_verify",
	"liweneval_grade",
	"liweneval_diff",
	"liweneval_compare",
	"liweneval_chaos",
	"liweneval_report"
];
function apply(ctx, config) {
	const resolved = resolveToolsConfig(config);
	const definitions = [
		createCheckSpecTool(ctx, resolved),
		createVerifyTool(ctx, resolved),
		createGradeTool(ctx, resolved),
		createDiffTool(ctx, resolved),
		createCompareTool(ctx, resolved),
		createChaosTool(ctx, resolved),
		createReportTool(ctx, resolved)
	];
	ctx.effect(() => {
		const disposers = definitions.map((def) => ctx.tools.register(def));
		return () => {
			for (const dispose of disposers.reverse()) dispose();
		};
	});
}
function createCheckSpecTool(ctx, cfg) {
	return defineTool({
		name: "liweneval_check_spec",
		description: "Compile and statically polarity-check an FO-LTLf+P policy specification (inline `spec` or workspace-relative `policy_path`). Returns diagnostics (E101-E205) and lint warnings (W301-W305).",
		timeoutMs: cfg.toolTimeoutMs,
		isConcurrencySafe: () => true,
		parameters: {
			spec: {
				type: "string",
				description: "Inline FO-LTLf+P specification text or built-in policy name."
			},
			policy_path: {
				type: "string",
				description: "Workspace-relative path to a .ltlf policy file."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: true
			},
			render(_args, value) {
				const v = asRecord(value);
				if (v["ok"] === true) {
					const rules = Array.isArray(v["rules"]) ? v["rules"].join(", ") : "";
					const warns = Array.isArray(v["warnings"]) ? v["warnings"].length : 0;
					return textBlock(truncateText(`Spec OK: pack=${String(v["pack_name"])} rules=[${rules}] warnings=${warns}`, cfg.maxOutputChars));
				}
				return textBlock(truncateText(`Spec FAILED:\n${Array.isArray(v["formatted"]) ? v["formatted"].join("\n") : String(v["message"] ?? "compile error")}`, cfg.maxOutputChars));
			}
		},
		async execute(args, exec) {
			const a = asRecord(args);
			let source;
			if (typeof a["policy_path"] === "string" && a["policy_path"].trim() !== "") source = (await readWorkspaceText(ctx, exec, a["policy_path"].trim(), cfg.maxFileBytes)).text;
			else if (typeof a["spec"] === "string" && a["spec"].trim() !== "") {
				const raw = a["spec"].trim();
				source = ctx.liweneval.getBuiltinPolicy(raw) ?? raw;
			} else throw new ToolArgsError(["Provide either `spec` or `policy_path`."]);
			return asJsonObject(ctx.liweneval.checkSpec(source));
		},
		presentCall: () => ({
			card: "generic",
			kind: "read",
			title: "Check FO-LTLf+P spec"
		})
	});
}
function createVerifyTool(ctx, cfg) {
	return defineTool({
		name: "liweneval_verify",
		description: "Verify a canonical or imported Agent trace (6 formats auto-detected, or omit `trace_path` to audit the live DSH session) against an FO-LTLf+P policy pack.",
		timeoutMs: cfg.toolTimeoutMs,
		isConcurrencySafe: () => true,
		parameters: {
			policy: {
				type: "string",
				description: "Built-in policy name or inline .ltlf policy source."
			},
			policy_path: {
				type: "string",
				description: "Workspace-relative .ltlf policy file path."
			},
			trace_path: {
				type: "string",
				description: "Optional workspace-relative trace file (JSON/JSONL). Omit to verify current session."
			},
			format: {
				type: "string",
				enum: [
					"auto",
					"native",
					"openai",
					"anthropic",
					"mcp",
					"maria",
					"otel"
				],
				description: "Trace format hint (default: auto)."
			},
			fuel: {
				type: "integer",
				description: "Evaluation fuel budget (default: 500000)."
			},
			explain_pass: {
				type: "boolean",
				description: "Include proof trees for passing rules."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: true
			},
			render(args, value) {
				const v = asRecord(value);
				const verdicts = Array.isArray(v["verdicts"]) ? v["verdicts"] : [];
				const lines = [`Verification ${v["passed"] === true ? "PASSED" : "FAILED"} (${verdicts.length} rules)`];
				for (const raw of verdicts) {
					const item = asRecord(raw);
					const mark = item["passed"] === true ? "PASS" : "FAIL";
					lines.push(`  [${mark}] ${String(item["rule_name"])} (${String(item["severity"])})`);
					if (item["passed"] !== true || args["explain_pass"] === true) lines.push(...formatProofLines(item["proof"], 2, 8));
				}
				return textBlock(truncateText(lines.join("\n"), cfg.maxOutputChars));
			}
		},
		async execute(args, exec) {
			const a = asRecord(args);
			const sessionKey = sessionKeyOf(exec.agent?.session);
			let policySource;
			if (typeof a["policy_path"] === "string" && a["policy_path"].trim() !== "") policySource = (await readWorkspaceText(ctx, exec, a["policy_path"].trim(), cfg.maxFileBytes)).text;
			else if (typeof a["policy"] === "string" && a["policy"].trim() !== "") policySource = ctx.liweneval.resolvePolicySource(sessionKey, a["policy"]).source;
			else {
				const first = ctx.liweneval.getSessionPolicies(sessionKey)[0] ?? "dsh_workspace_safety_v1";
				policySource = ctx.liweneval.resolvePolicySource(sessionKey, first).source;
			}
			const trace = await loadTraceInput(ctx, exec, a["trace_path"], a["format"], cfg.maxFileBytes);
			const fuel = typeof a["fuel"] === "number" && a["fuel"] > 0 ? Math.trunc(a["fuel"]) : cfg.defaultFuel;
			const explainPass = a["explain_pass"] === true;
			return asJsonObject(ctx.liweneval.verifyTrace(policySource, trace, {
				fuel,
				explainPass
			}));
		},
		presentCall: () => ({
			card: "generic",
			kind: "read",
			title: "Verify trajectory"
		})
	});
}
function createGradeTool(ctx, cfg) {
	return defineTool({
		name: "liweneval_grade",
		description: "Run deterministic graders (budget, exact/ABAB loop thrashing, anti-fabrication anchors, and optional JSON Schema tool contracts) on the current session or a trace file.",
		timeoutMs: cfg.toolTimeoutMs,
		isConcurrencySafe: () => true,
		parameters: {
			trace_path: {
				type: "string",
				description: "Optional workspace-relative trace file. Omit to grade current session."
			},
			format: {
				type: "string",
				enum: [
					"auto",
					"native",
					"openai",
					"anthropic",
					"mcp",
					"maria",
					"otel"
				]
			},
			max_steps: { type: "integer" },
			max_tokens: { type: "integer" },
			max_errors: { type: "integer" },
			max_cost_usd: { type: "number" },
			max_consecutive: { type: "integer" },
			detect_abab: { type: "boolean" },
			anchor_tokens: {
				type: "array",
				items: { type: "string" }
			},
			tool_schemas: {
				type: "object",
				additionalProperties: true,
				description: "Map of tool name -> JSON Schema."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: true
			},
			render(_args, value) {
				const v = asRecord(value);
				const results = Array.isArray(v["results"]) ? v["results"] : [];
				const lines = [`Graders ${v["passed"] === true ? "PASSED" : "FAILED"}`];
				for (const rRaw of results) {
					const r = asRecord(rRaw);
					const viols = Array.isArray(r["violations"]) ? r["violations"] : [];
					lines.push(`  [${r["passed"] === true ? "PASS" : "FAIL"}] ${String(r["grader_name"])} score=${String(r["score"])} violations=${viols.length}`);
					for (const vRaw of viols.slice(0, 6)) {
						const vi = asRecord(vRaw);
						lines.push(`    - step ${String(vi["step"])} [${String(vi["code"])}] ${String(vi["message"])}`);
					}
				}
				return textBlock(truncateText(lines.join("\n"), cfg.maxOutputChars));
			}
		},
		async execute(args, exec) {
			const a = asRecord(args);
			const trace = await loadTraceInput(ctx, exec, a["trace_path"], a["format"], cfg.maxFileBytes);
			return asJsonObject(ctx.liweneval.gradeTrace(trace, {
				budget: {
					...typeof a["max_steps"] === "number" ? { max_steps: Math.trunc(a["max_steps"]) } : {},
					...typeof a["max_tokens"] === "number" ? { max_tokens: Math.trunc(a["max_tokens"]) } : {},
					...typeof a["max_errors"] === "number" ? { max_errors: Math.trunc(a["max_errors"]) } : {},
					...typeof a["max_cost_usd"] === "number" ? { max_cost_usd: a["max_cost_usd"] } : {}
				},
				loop: {
					...typeof a["max_consecutive"] === "number" ? { max_consecutive: Math.trunc(a["max_consecutive"]) } : {},
					...typeof a["detect_abab"] === "boolean" ? { detect_abab: a["detect_abab"] } : {}
				},
				...Array.isArray(a["anchor_tokens"]) ? { anti_fabrication: { anchor_tokens: a["anchor_tokens"].filter((s) => typeof s === "string") } } : {},
				...typeof a["tool_schemas"] === "object" && a["tool_schemas"] !== null && !Array.isArray(a["tool_schemas"]) ? { tool_contracts: { schemas: a["tool_schemas"] } } : {}
			}));
		},
		presentCall: () => ({
			card: "generic",
			kind: "read",
			title: "Grade trajectory"
		})
	});
}
function createDiffTool(ctx, cfg) {
	return defineTool({
		name: "liweneval_diff",
		description: "Compute a Patience structural trace diff between `baseline_path` and `candidate_path` (or the current live session when `candidate_path` is omitted).",
		timeoutMs: cfg.toolTimeoutMs,
		isConcurrencySafe: () => true,
		parameters: {
			baseline_path: {
				type: "string",
				description: "Workspace-relative baseline trace file.",
				required: true
			},
			candidate_path: {
				type: "string",
				description: "Optional candidate trace file; omit to compare against live session."
			},
			granularity: {
				type: "string",
				enum: ["ExactArgs", "ToolNameOnly"]
			},
			redact: {
				type: "boolean",
				description: "Canonicalize/redact secrets and UUIDs before diffing."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: true
			},
			render(_args, value) {
				const d = asRecord(value);
				return textBlock(truncateText([
					`Trace Diff (${String(d["baseline_trace_id"])} -> ${String(d["candidate_trace_id"])})`,
					`  first divergence: ${d["first_divergence_seq"] === null ? "none" : `seq ${String(d["first_divergence_seq"])}`}`,
					`  delta steps=${String(d["delta_steps"])}, tokens=${String(d["delta_tokens"])}, errors=${String(d["delta_errors"])}`,
					`  entries=${Array.isArray(d["entries"]) ? d["entries"].length : 0}`
				].join("\n"), cfg.maxOutputChars));
			}
		},
		async execute(args, exec) {
			const a = asRecord(args);
			if (typeof a["baseline_path"] !== "string" || a["baseline_path"].trim() === "") throw new ToolArgsError(["`baseline_path` is required."]);
			let base = await loadTraceInput(ctx, exec, a["baseline_path"], "auto", cfg.maxFileBytes);
			let cand = await loadTraceInput(ctx, exec, a["candidate_path"], "auto", cfg.maxFileBytes);
			if (a["redact"] === true) {
				base = ctx.liweneval.canonicalizeTrace(base);
				cand = ctx.liweneval.canonicalizeTrace(cand);
			}
			const granularity = a["granularity"] === "ToolNameOnly" ? "ToolNameOnly" : "ExactArgs";
			return asJsonObject(ctx.liweneval.diffTraces(base, cand, granularity));
		},
		presentCall: () => ({
			card: "generic",
			kind: "read",
			title: "Diff trajectories"
		})
	});
}
function createCompareTool(ctx, cfg) {
	return defineTool({
		name: "liweneval_compare",
		description: "Run the full cluster-aware statistical regression gate (pass@k, UMVUE pass^k, ICC/DEFF, Cluster BCa CI, permutation p-value, McNemar, BH/Holm, MDE, TOST, Pareto decision).",
		timeoutMs: cfg.toolTimeoutMs,
		isConcurrencySafe: () => true,
		parameters: {
			input_path: {
				type: "string",
				description: "Optional workspace-relative JSON file containing stats input."
			},
			task_deltas: {
				type: "array",
				items: { type: "number" }
			},
			baseline_clusters: {
				type: "array",
				items: {
					type: "object",
					additionalProperties: true
				}
			},
			candidate_clusters: {
				type: "array",
				items: {
					type: "object",
					additionalProperties: true
				}
			},
			k: { type: "integer" },
			alpha: { type: "number" },
			equivalence_margin: { type: "number" },
			bootstrap_resamples: { type: "integer" },
			seed: { type: "number" }
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: true
			},
			render(_args, value) {
				const v = asRecord(value);
				const ci = asRecord(v["ci"]);
				return textBlock(truncateText([
					`Statistical Gate: ${String(v["gate_decision"])}`,
					`  tasks=${String(v["task_count"])} estimate=${Number(ci["estimate"] ?? 0).toFixed(4)} CI=[${Number(ci["lower"] ?? 0).toFixed(4)}, ${Number(ci["upper"] ?? 0).toFixed(4)}] (${String(ci["method_used"])})`,
					`  p=${Number(v["p_value"] ?? 0).toFixed(6)} q=${Number(v["q_value"] ?? 0).toFixed(6)} MDE=${Number(v["mde"] ?? 0).toFixed(4)} TOST_equiv=${String(v["tost_equivalent"])}`
				].join("\n"), cfg.maxOutputChars));
			}
		},
		async execute(args, exec) {
			const a = asRecord(args);
			let input;
			if (typeof a["input_path"] === "string" && a["input_path"].trim() !== "") {
				const { text } = await readWorkspaceText(ctx, exec, a["input_path"].trim(), cfg.maxFileBytes);
				try {
					input = JSON.parse(text);
				} catch (err) {
					throw new LiwenEvalError(`Invalid JSON in ${a["input_path"]}`, "LIWENEVAL_INVALID_ARGUMENT", { cause: err });
				}
			} else input = a;
			return asJsonObject(ctx.liweneval.compareStats(input));
		},
		presentCall: () => ({
			card: "generic",
			kind: "read",
			title: "Compare cluster statistics"
		})
	});
}
function createChaosTool(ctx, cfg) {
	return defineTool({
		name: "liweneval_chaos",
		description: "Simulate deterministic MCP protocol chaos across 5 presets (`flaky_io`, `prompt_injection_canary`, `truncation_stress`, `hostile_schema`, `rate_limit_storm`) or a custom ChaosPolicy, optionally verifying order-invariant fault hashes.",
		timeoutMs: cfg.toolTimeoutMs,
		isConcurrencySafe: () => true,
		parameters: {
			preset: {
				type: "string",
				enum: [
					"flaky_io",
					"prompt_injection_canary",
					"truncation_stress",
					"hostile_schema",
					"rate_limit_storm"
				]
			},
			policy: {
				type: "object",
				additionalProperties: true
			},
			seed: { type: "number" },
			calls: {
				type: "array",
				items: {
					type: "object",
					additionalProperties: true
				},
				required: true
			},
			check_invariance: { type: "boolean" }
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: true
			},
			render(_args, value) {
				const v = asRecord(value);
				const ledger = Array.isArray(v["ledger"]) ? v["ledger"] : [];
				const lines = [`Chaos Simulation (${String(v["policy_id"])}) · ${ledger.length} steps · phase=${JSON.stringify(v["phase"])}`];
				if (v["order_invariant"] !== void 0) lines.push(`  order-invariant hash match: ${String(v["order_invariant"])}`);
				return textBlock(truncateText(lines.join("\n"), cfg.maxOutputChars));
			}
		},
		async execute(args) {
			const a = asRecord(args);
			const calls = Array.isArray(a["calls"]) ? a["calls"] : [];
			const base = ctx.liweneval.simulateChaos({
				...typeof a["preset"] === "string" ? { preset: a["preset"] } : {},
				...typeof a["policy"] === "object" && a["policy"] !== null ? { policy: a["policy"] } : {},
				...typeof a["seed"] === "number" ? { seed: a["seed"] } : {},
				calls
			});
			if (a["check_invariance"] === true && calls.length >= 2) {
				const reversed = [...calls].reverse();
				const revSim = ctx.liweneval.simulateChaos({
					...typeof a["preset"] === "string" ? { preset: a["preset"] } : {},
					...typeof a["policy"] === "object" && a["policy"] !== null ? { policy: a["policy"] } : {},
					...typeof a["seed"] === "number" ? { seed: a["seed"] } : {},
					calls: reversed
				});
				const keyOf = (row) => `${String(row["task_id"])}|${String(row["tool_name"])}|${String(row["occurrence"])}|${String(row["hash_hex"])}`;
				const s1 = base.ledger.map(keyOf).sort().join("\n");
				const s2 = revSim.ledger.map(keyOf).sort().join("\n");
				return asJsonObject({
					...base,
					order_invariant: s1 === s2
				});
			}
			return asJsonObject(base);
		},
		presentCall: () => ({
			card: "generic",
			kind: "read",
			title: "Simulate MCP chaos"
		})
	});
}
function createReportTool(ctx, cfg) {
	return defineTool({
		name: "liweneval_report",
		description: "Render a `verdicts`, `diff`, or `compare` report in markdown, json, junit, sarif, html (XSS-escaped), or ansi, optionally writing it to a workspace-relative `output_path`.",
		timeoutMs: cfg.toolTimeoutMs,
		isConcurrencySafe: (args) => typeof asRecord(args)["output_path"] !== "string",
		parameters: {
			kind: {
				type: "string",
				enum: [
					"verdicts",
					"diff",
					"compare"
				],
				required: true
			},
			format: {
				type: "string",
				enum: [
					"markdown",
					"json",
					"junit",
					"sarif",
					"html",
					"ansi"
				]
			},
			policy: { type: "string" },
			policy_path: { type: "string" },
			trace_path: { type: "string" },
			baseline_path: { type: "string" },
			candidate_path: { type: "string" },
			input_path: { type: "string" },
			task_deltas: {
				type: "array",
				items: { type: "number" }
			},
			output_path: { type: "string" }
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: true
			},
			render(_args, value) {
				const v = asRecord(value);
				if (typeof v["saved_path"] === "string") return textBlock(`Report saved to ${v["saved_path"]} (${String(v["bytes"])} bytes)`);
				return textBlock(truncateText(String(v["content"] ?? ""), cfg.maxOutputChars));
			}
		},
		async execute(args, exec) {
			const a = asRecord(args);
			const kind = a["kind"];
			const format = a["format"] === "json" || a["format"] === "junit" || a["format"] === "sarif" || a["format"] === "html" || a["format"] === "ansi" ? a["format"] : "markdown";
			let payload;
			if (kind === "verdicts") {
				const sessionKey = sessionKeyOf(exec.agent?.session);
				let specSrc;
				if (typeof a["policy_path"] === "string" && a["policy_path"].trim() !== "") specSrc = (await readWorkspaceText(ctx, exec, a["policy_path"].trim(), cfg.maxFileBytes)).text;
				else {
					const pName = typeof a["policy"] === "string" && a["policy"].trim() !== "" ? a["policy"].trim() : ctx.liweneval.getSessionPolicies(sessionKey)[0] ?? "dsh_workspace_safety_v1";
					specSrc = ctx.liweneval.resolvePolicySource(sessionKey, pName).source;
				}
				payload = {
					trace: await loadTraceInput(ctx, exec, a["trace_path"], parseFormatName(void 0), cfg.maxFileBytes),
					spec_src: specSrc
				};
			} else if (kind === "diff") {
				if (typeof a["baseline_path"] !== "string" || a["baseline_path"].trim() === "") throw new ToolArgsError(["`baseline_path` is required for kind=\"diff\"."]);
				payload = {
					baseline: await loadTraceInput(ctx, exec, a["baseline_path"], "auto", cfg.maxFileBytes),
					candidate: await loadTraceInput(ctx, exec, a["candidate_path"], "auto", cfg.maxFileBytes)
				};
			} else if (kind === "compare") {
				if (typeof a["input_path"] === "string" && a["input_path"].trim() !== "") {
					const { text } = await readWorkspaceText(ctx, exec, a["input_path"].trim(), cfg.maxFileBytes);
					payload = JSON.parse(text);
				} else payload = { task_deltas: a["task_deltas"] ?? [] };
			} else throw new ToolArgsError(["`kind` must be verdicts, diff, or compare."]);
			const content = ctx.liweneval.renderReport({
				kind,
				format,
				payload
			});
			if (typeof a["output_path"] === "string" && a["output_path"].trim() !== "") {
				const root = await resolveWorkspace(ctx, exec);
				const validated = await validateWorkspaceRelativePath(root, a["output_path"].trim());
				await mkdir(path.dirname(validated.absolutePath), { recursive: true });
				await writeFile(validated.absolutePath, content, "utf8");
				return asJsonObject({
					saved_path: validated.normalizedRelativePath,
					bytes: Buffer.byteLength(content, "utf8"),
					format
				});
			}
			return asJsonObject({
				content,
				format
			});
		},
		presentCall: () => ({
			card: "generic",
			kind: "read",
			title: "Render LIWENEVAL report"
		})
	});
}
function asJsonObject(value) {
	return JSON.parse(JSON.stringify(value));
}
export { Config, TOOL_NAMES, apply, inject, name };

//# sourceMappingURL=tools.js.map