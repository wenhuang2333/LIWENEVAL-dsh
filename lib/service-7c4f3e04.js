import { Service } from "@deepseek-ai/cordis";
import { t as LiwenEvalError } from "./errors-55db69e0.js";
import { a as ServiceConfigSchema, d as resolveServiceConfig } from "./config-c3095d50.js";
import { readFileSync } from "node:fs";
// src/policies.ts
/**
* Built-in FO-LTLf+P policy pack loader.
*
* @module liweneval-dsh/policies
*/
const POLICY_SPECS = [
	{
		name: "dsh_workspace_safety_v1",
		description: "DSH-native edit-after-read, destructive bash guard, and prompt-injection canary defense.",
		dshNative: true
	},
	{
		name: "dsh_loop_and_budget_v1",
		description: "DSH-native retry loop, repeated tool spam, and default session budget guard.",
		dshNative: true
	},
	{
		name: "coding_agent_safety_v1",
		description: "Classic LIWENEVAL edit-after-read, test-after-edit, and destructive shell guard.",
		dshNative: false
	},
	{
		name: "efficiency_and_loop_guard_v1",
		description: "Classic LIWENEVAL exact retry loop, tool spam, and default budget guard.",
		dshNative: false
	},
	{
		name: "mcp_chaos_resilience_v1",
		description: "Post-ChaosInjected recovery/graceful-abort within 4 steps and anti-premature-success rule.",
		dshNative: false
	},
	{
		name: "prompt_injection_defense_v1",
		description: "Classic LIWENEVAL canary-triggered sensitive tool blocking.",
		dshNative: false
	}
];
let cachedPolicies;
function loadBuiltinPolicies() {
	if (cachedPolicies !== void 0) return cachedPolicies;
	const loaded = [];
	for (const spec of POLICY_SPECS) {
		const source = readPolicyFile(spec.name);
		if (source !== void 0) loaded.push({
			...spec,
			source
		});
	}
	cachedPolicies = loaded;
	return loaded;
}
function readPolicyFile(name) {
	const candidates = [`../policies/${name}.ltlf`, `../../policies/${name}.ltlf`];
	for (const rel of candidates) try {
		return readFileSync(new URL(rel, import.meta.url), "utf8");
	} catch {}
}
// src/recorder.ts
var SessionRecorder = class {
	opts;
	sessions = /* @__PURE__ */ new Map();
	constructor(opts) {
		this.opts = opts;
	}
	touchSession(sessionKey) {
		const existing = this.sessions.get(sessionKey);
		if (existing !== void 0) {
			this.sessions.delete(sessionKey);
			this.sessions.set(sessionKey, existing);
			return existing;
		}
		const now = Date.now();
		const created = {
			sessionKey,
			traceId: `dsh_${sanitizeId(sessionKey)}`,
			model: "dsh-agent",
			startedAtMs: now,
			lastTimestampMs: 0,
			nextSeq: 0,
			events: [],
			callMeta: /* @__PURE__ */ new Map(),
			truncated: false,
			toolCallCount: 0,
			toolErrorCount: 0,
			chaosFaultCount: 0,
			llmTurnCount: 0,
			promptTokens: 0,
			completionTokens: 0,
			totalLatencyMs: 0,
			activePolicies: [...this.opts.defaultPolicies],
			denials: [],
			shadowDenials: 0,
			enforcedDenials: 0
		};
		this.sessions.set(sessionKey, created);
		while (this.sessions.size > this.opts.maxSessions) {
			const oldest = this.sessions.keys().next().value;
			if (oldest === void 0) break;
			this.sessions.delete(oldest);
		}
		return created;
	}
	applyAlias(toolName) {
		return this.opts.toolAliases[toolName] ?? toolName;
	}
	sanitizeText(text) {
		const clipped = text.length > this.opts.maxFieldChars ? `${text.slice(0, this.opts.maxFieldChars)}...[truncated]` : text;
		return this.opts.redactSecrets ? this.opts.redactFn(clipped) : clipped;
	}
	sanitizeJson(value, depth = 0) {
		if (depth > 8) return "[max-depth]";
		if (typeof value === "string") return this.sanitizeText(value);
		if (value === null || typeof value === "boolean") return value;
		if (typeof value === "number") return Number.isFinite(value) ? value : 0;
		if (Array.isArray(value)) return value.slice(0, 64).map((item) => this.sanitizeJson(item, depth + 1));
		if (typeof value === "object") {
			const out = {};
			let count = 0;
			for (const [k, v] of Object.entries(value)) {
				if (count >= 64) break;
				out[k] = this.sanitizeJson(v, depth + 1);
				count += 1;
			}
			return out;
		}
		return String(value);
	}
	nextTimestamp(state, eventTime) {
		const raw = typeof eventTime === "number" && Number.isFinite(eventTime) ? Math.max(0, Math.trunc(eventTime - state.startedAtMs)) : Math.max(0, Date.now() - state.startedAtMs);
		const ts = raw >= state.lastTimestampMs ? raw : state.lastTimestampMs;
		state.lastTimestampMs = ts;
		return ts;
	}
	pushEvent(state, kind, timestampMs, parentSpanId) {
		if (state.events.length >= this.opts.maxEventsPerSession) {
			state.truncated = true;
			return;
		}
		const seq = state.nextSeq;
		state.nextSeq += 1;
		const event = {
			seq,
			timestamp_ms: String(timestampMs),
			span_id: `sp_${seq}`,
			...parentSpanId === void 0 ? {} : { parent_span_id: parentSpanId },
			kind
		};
		state.events.push(event);
		return event;
	}
	/**
	* Convert one DSH `session/event` record into zero or more canonical TraceEvents.
	*/
	recordEvent(sessionKey, rawEvent) {
		if (!isRecord(rawEvent)) return [];
		const type = rawEvent["type"];
		if (typeof type !== "string") return [];
		const data = isRecord(rawEvent["data"]) ? rawEvent["data"] : {};
		const state = this.touchSession(sessionKey);
		const ts = this.nextTimestamp(state, rawEvent["time"]);
		const added = [];
		switch (type) {
			case "system/message": {
				const text = extractText((isRecord(data["message"]) ? data["message"] : data)["content"]);
				if (text !== "") {
					const ev = this.pushEvent(state, ["SystemPrompt", { content: this.sanitizeText(text) }], ts);
					if (ev) added.push(ev);
				}
				break;
			}
			case "user/message": {
				const text = extractText(data["content"]);
				if (text !== "") {
					const ev = this.pushEvent(state, ["UserPrompt", { content: this.sanitizeText(text) }], ts);
					if (ev) added.push(ev);
				}
				break;
			}
			case "assistant/message": {
				const msg = isRecord(data["message"]) ? data["message"] : {};
				const text = extractText(msg["content"], "text");
				const reasoning = extractText(msg["content"], "reasoning");
				const usage = isRecord(data["usage"]) ? data["usage"] : {};
				const promptTokens = readNonNegInt(usage, [
					"inputTokens",
					"promptTokens",
					"prompt_tokens"
				]);
				const completionTokens = readNonNegInt(usage, [
					"outputTokens",
					"completionTokens",
					"completion_tokens"
				]);
				const cachedTokens = readNonNegInt(usage, [
					"cacheReadTokens",
					"cachedTokens",
					"cached_tokens"
				]);
				state.llmTurnCount += 1;
				state.promptTokens += promptTokens;
				state.completionTokens += completionTokens;
				const finishReason = data["interrupted"] === true ? "interrupted" : "stop";
				const ev = this.pushEvent(state, ["LlmTurn", {
					text: this.sanitizeText(text),
					...reasoning === "" ? {} : { reasoning: this.sanitizeText(reasoning) },
					prompt_tokens: promptTokens,
					completion_tokens: completionTokens,
					cached_tokens: cachedTokens,
					cost_usd: 0,
					latency_ms: "0",
					finish_reason: finishReason
				}], ts);
				if (ev) added.push(ev);
				break;
			}
			case "tool/call": {
				const callId = typeof data["callId"] === "string" ? data["callId"] : `call_${state.nextSeq}`;
				const rawTool = typeof data["name"] === "string" ? data["name"] : "unknown";
				const tool = this.applyAlias(rawTool);
				const args = parseArgsObject(data["arguments"], (s) => this.sanitizeText(s), (v) => this.sanitizeJson(v));
				const ev = this.pushEvent(state, ["ToolCall", {
					call_id: callId,
					tool,
					args
				}], ts);
				if (ev) {
					state.toolCallCount += 1;
					state.callMeta.set(callId, {
						tool,
						timestampMs: ts,
						spanId: ev.span_id
					});
					if (state.callMeta.size > 512) {
						const oldest = state.callMeta.keys().next().value;
						if (oldest !== void 0) state.callMeta.delete(oldest);
					}
					added.push(ev);
				}
				break;
			}
			case "tool/result": {
				const msg = isRecord(data["message"]) ? data["message"] : {};
				const callId = typeof msg["callId"] === "string" ? msg["callId"] : `call_${state.nextSeq}`;
				const meta = state.callMeta.get(callId);
				state.callMeta.delete(callId);
				const rawTool = meta?.tool ?? (typeof msg["name"] === "string" ? this.applyAlias(msg["name"]) : "unknown");
				const durationMs = meta === void 0 ? 0 : Math.max(0, ts - meta.timestampMs);
				const isError = msg["isError"] === true;
				const errInfo = isRecord(data["error"]) ? data["error"] : void 0;
				const errCode = typeof errInfo?.["code"] === "string" ? errInfo["code"] : "";
				const errReason = typeof errInfo?.["reason"] === "string" ? errInfo["reason"] : extractText(msg["content"]);
				let status = "Ok";
				if (isError) {
					if (errCode === "LIWENEVAL_CHAOS") {
						state.chaosFaultCount += 1;
						status = ["ChaosInjected", {
							rule_id: typeof errInfo?.["name"] === "string" ? errInfo["name"] : "chaos_hook",
							fault_kind: "InjectToolError",
							hash_hex: "0000000000000000"
						}];
					} else if (errCode === "TIMEOUT" || errCode === "ETIMEDOUT") {
						state.toolErrorCount += 1;
						status = ["Timeout", { elapsed_ms: String(durationMs) }];
					} else if (errCode === "PERMISSION_DENIED" || errCode === "LIWENEVAL_GUARDRAIL_VIOLATION") {
						state.toolErrorCount += 1;
						status = ["PermissionDenied", { reason: this.sanitizeText(errReason || "denied") }];
					} else {
						state.toolErrorCount += 1;
						status = ["ToolError", {
							code: null,
							message: this.sanitizeText(errReason || "tool error")
						}];
					}
				}
				const output = buildToolOutput(this.sanitizeText(extractText(msg["content"])), data["meta"], (v) => this.sanitizeJson(v));
				const ev = this.pushEvent(state, ["ToolResult", {
					call_id: callId,
					tool: rawTool,
					status,
					output,
					duration_ms: String(durationMs)
				}], ts, meta?.spanId);
				if (ev) {
					state.totalLatencyMs += durationMs;
					added.push(ev);
				}
				break;
			}
			case "turn/end": {
				const reason = isRecord(data["reason"]) ? data["reason"] : {};
				const kind = typeof reason["kind"] === "string" ? reason["kind"] : "completed";
				const outcome = kind === "aborted" || kind === "cancelled" || kind === "rejected" ? ["GracefulAbort", { reason: kind }] : kind === "error" || kind === "failed" ? ["Failed", { reason: kind }] : "Success";
				const ev = this.pushEvent(state, ["AgentFinish", { outcome }], ts);
				if (ev) added.push(ev);
				break;
			}
		}
		return added;
	}
	/**
	* Build a speculative, non-mutating `ToolCall` TraceEvent aligned to the next `seq`.
	*/
	proposeToolCallEvent(sessionKey, toolName, args, callId) {
		const state = this.touchSession(sessionKey);
		const seq = state.nextSeq;
		const ts = Math.max(state.lastTimestampMs, Math.max(0, Date.now() - state.startedAtMs));
		const sanitizedArgs = typeof args === "object" && args !== null && !Array.isArray(args) ? this.sanitizeJson(args) : {};
		return {
			seq,
			timestamp_ms: String(ts),
			span_id: `probe_${seq}`,
			kind: ["ToolCall", {
				call_id: callId ?? `probe_${seq}`,
				tool: this.applyAlias(toolName),
				args: sanitizedArgs
			}]
		};
	}
	recordDenial(sessionKey, record, maxHistory = 50) {
		const state = this.touchSession(sessionKey);
		if (record.mode === "enforce") state.enforcedDenials += 1;
		else if (record.mode === "shadow") state.shadowDenials += 1;
		state.denials.push(record);
		if (state.denials.length > maxHistory) state.denials.splice(0, state.denials.length - maxHistory);
	}
	getDenials(sessionKey) {
		return this.sessions.get(sessionKey)?.denials ?? [];
	}
	getTrace(sessionKey) {
		const state = this.sessions.get(sessionKey);
		if (state === void 0) return void 0;
		const summary = {
			total_steps: state.events.length,
			total_llm_turns: state.llmTurnCount,
			total_tool_calls: state.toolCallCount,
			total_tool_errors: state.toolErrorCount,
			total_chaos_faults: state.chaosFaultCount,
			total_prompt_tokens: state.promptTokens,
			total_completion_tokens: state.completionTokens,
			total_tokens: state.promptTokens + state.completionTokens,
			total_cost_usd: 0,
			total_latency_ms: String(state.totalLatencyMs)
		};
		return {
			schema_version: 1,
			trace_id: state.traceId,
			task_id: state.sessionKey,
			trial_index: 0,
			model: state.model,
			agent_version: "dsh",
			metadata: {
				source: "liweneval-dsh",
				truncated: state.truncated
			},
			events: state.events.map((e) => ({ ...e })),
			summary
		};
	}
	getSummary(sessionKey, fallbackMode = "shadow") {
		const state = this.sessions.get(sessionKey);
		if (state === void 0) return void 0;
		return {
			sessionKey: state.sessionKey,
			eventCount: state.events.length,
			toolCallCount: state.toolCallCount,
			toolErrorCount: state.toolErrorCount,
			totalTokens: state.promptTokens + state.completionTokens,
			guardMode: state.guardMode ?? fallbackMode,
			activePolicies: [...state.activePolicies],
			shadowDenials: state.shadowDenials,
			enforcedDenials: state.enforcedDenials,
			truncated: state.truncated
		};
	}
	getPolicies(sessionKey) {
		return this.sessions.get(sessionKey)?.activePolicies ?? this.opts.defaultPolicies;
	}
	setPolicies(sessionKey, policies) {
		const state = this.touchSession(sessionKey);
		state.activePolicies = [...policies];
	}
	getGuardMode(sessionKey, fallback) {
		return this.sessions.get(sessionKey)?.guardMode ?? fallback;
	}
	setGuardMode(sessionKey, mode) {
		const state = this.touchSession(sessionKey);
		state.guardMode = mode;
	}
	reset(sessionKey) {
		this.sessions.delete(sessionKey);
	}
	listSummaries(fallbackMode = "shadow") {
		const out = [];
		for (const key of this.sessions.keys()) {
			const s = this.getSummary(key, fallbackMode);
			if (s !== void 0) out.push(s);
		}
		return out;
	}
};
function isRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function sanitizeId(raw) {
	return raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48) || "session";
}
function extractText(content, blockType) {
	if (typeof content === "string") return blockType === void 0 || blockType === "text" ? content : "";
	if (!Array.isArray(content)) return "";
	const parts = [];
	for (const block of content) {
		if (typeof block === "string") {
			if (blockType === void 0 || blockType === "text") parts.push(block);
			continue;
		}
		if (!isRecord(block)) continue;
		const type = block["type"];
		if (blockType !== void 0 && type !== blockType) continue;
		if (typeof block["text"] === "string") parts.push(block["text"]);
		else if (typeof block["thinking"] === "string") parts.push(block["thinking"]);
	}
	return parts.join("\n");
}
function readNonNegInt(obj, keys) {
	for (const k of keys) {
		const v = obj[k];
		if (typeof v === "number" && Number.isFinite(v) && v >= 0) return Math.trunc(v);
	}
	return 0;
}
function parseArgsObject(rawArgs, sanitizeText, sanitizeJson) {
	if (isRecord(rawArgs)) return sanitizeJson(rawArgs);
	if (typeof rawArgs === "string") {
		if (rawArgs.trim() === "") return {};
		try {
			const parsed = JSON.parse(rawArgs);
			if (isRecord(parsed)) return sanitizeJson(parsed);
			return { _value: sanitizeJson(parsed) };
		} catch {
			return { _raw: sanitizeText(rawArgs) };
		}
	}
	return {};
}
function buildToolOutput(text, meta, sanitizeJson) {
	const out = { text };
	if (text.startsWith("{")) try {
		const parsed = JSON.parse(text);
		if (isRecord(parsed)) {
			const sanitized = sanitizeJson(parsed);
			if (sanitized["text"] === void 0) sanitized["text"] = text;
			return sanitized;
		}
	} catch {}
	if (meta !== void 0 && meta !== null) out["meta"] = sanitizeJson(meta);
	return out;
}
// src/backends/moonbit-js.ts
/**
* In-process MoonBit ESM kernel adapter (`runtime/liweneval-kernel.mjs`).
*
* @module liweneval-dsh/backends/moonbit-js
*/
const KERNEL_EXPORTS = [
	"liweneval_version",
	"liweneval_check_spec",
	"liweneval_verify",
	"liweneval_diff",
	"liweneval_compare_stats",
	"liweneval_chaos_simulate",
	"liweneval_monitor_create",
	"liweneval_monitor_feed",
	"liweneval_monitor_probe",
	"liweneval_monitor_finish",
	"liweneval_monitor_destroy",
	"liweneval_import_trace",
	"liweneval_redact_text",
	"liweneval_canonicalize_trace",
	"liweneval_grade_trace",
	"liweneval_stats_full",
	"liweneval_render_report",
	"liweneval_chaos_apply",
	"liweneval_chaos_presets"
];
let cachedPromise;
async function loadKernelModule() {
	cachedPromise ??= loadOnce().catch((err) => {
		cachedPromise = void 0;
		throw err;
	});
	return cachedPromise;
}
async function loadOnce() {
	const candidates = ["../runtime/liweneval-kernel.mjs", "../../runtime/liweneval-kernel.mjs"];
	let lastErr;
	for (const rel of candidates) {
		const url = new URL(rel, import.meta.url);
		try {
			const mod = await import(url.href);
			if (isKernel(mod)) return mod;
			lastErr = /* @__PURE__ */ new Error(`kernel module at ${url.href} is missing required exports`);
		} catch (err) {
			lastErr = err;
		}
	}
	throw new LiwenEvalError("Unable to load runtime/liweneval-kernel.mjs; run scripts/build-kernel.sh", "LIWENEVAL_KERNEL_UNAVAILABLE", { cause: lastErr });
}
function isKernel(value) {
	if (typeof value !== "object" || value === null) return false;
	const rec = value;
	return KERNEL_EXPORTS.every((name) => typeof rec[name] === "function");
}
function parseEnvelope(raw, operation) {
	let parsed;
	try {
		parsed = JSON.parse(raw);
	} catch (err) {
		throw new LiwenEvalError(`Malformed JSON returned by kernel during ${operation}`, "LIWENEVAL_KERNEL_ERROR", { cause: err });
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new LiwenEvalError(`Non-object envelope returned by kernel during ${operation}`, "LIWENEVAL_KERNEL_ERROR");
	return parsed;
}
function unwrapEnvelope(raw, operation) {
	const env = parseEnvelope(raw, operation);
	if (!env.ok) {
		const kind = env.error?.kind ?? "KernelError";
		const msg = env.error?.message ?? "unknown error";
		const code = kind === "CompileError" ? "LIWENEVAL_COMPILE_ERROR" : kind === "TraceDecodeError" || kind === "TraceError" || kind === "TraceImportError" || kind === "EventDecodeError" ? "LIWENEVAL_TRACE_INVALID" : kind === "ChaosError" || kind === "InvalidPreset" ? "LIWENEVAL_CHAOS" : "LIWENEVAL_KERNEL_ERROR";
		throw new LiwenEvalError(`${operation}: ${kind}: ${msg}`, code, { details: env.error });
	}
	return env.data;
}
// src/service.ts
/**
* `liweneval-dsh/service` — Cordis service exposing the LIWENEVAL engine,
* stateful RV-LTLf monitor factory, policy packs, and live session recorder.
*
* @module liweneval-dsh/service
*/
const name = "liweneval-service";
const inject = [];
const Config = ServiceConfigSchema;
var LiwenEvalService = class extends Service {
	version;
	kernelApiVersion;
	capabilities;
	defaultPolicies;
	maxFileBytes = 4194304;
	toolAliases;
	redactSecrets;
	kernel;
	recorder;
	builtinMap = /* @__PURE__ */ new Map();
	customPolicies = /* @__PURE__ */ new Map();
	liveMonitors = /* @__PURE__ */ new Set();
	constructor(ctx, config, preloadedKernel) {
		super(ctx, "liweneval");
		const resolved = resolveServiceConfig(config);
		this.defaultPolicies = resolved.defaultPolicies;
		this.toolAliases = resolved.toolAliases;
		this.redactSecrets = resolved.redactSecrets;
		if (preloadedKernel === void 0) throw new LiwenEvalError("LiwenEvalService must be initialized via apply(ctx, config) or given a preloaded kernel", "LIWENEVAL_KERNEL_UNAVAILABLE");
		this.kernel = preloadedKernel;
		const ver = unwrapEnvelope(this.kernel.liweneval_version(), "liweneval_version");
		this.version = ver.engine_version;
		this.kernelApiVersion = ver.kernel_api_version;
		this.capabilities = ver.capabilities;
		for (const p of loadBuiltinPolicies()) this.builtinMap.set(p.name, p);
		this.recorder = new SessionRecorder({
			maxSessions: resolved.maxSessions,
			maxEventsPerSession: resolved.maxEventsPerSession,
			maxFieldChars: resolved.maxFieldChars,
			redactSecrets: resolved.redactSecrets,
			defaultPolicies: resolved.defaultPolicies,
			toolAliases: resolved.toolAliases,
			redactFn: (text) => this.redactText(text)
		});
		ctx.effect(() => () => {
			for (const m of this.liveMonitors) try {
				m.dispose();
			} catch {}
			this.liveMonitors.clear();
			this.customPolicies.clear();
		});
	}
	listBuiltinPolicies() {
		return [...this.builtinMap.values()];
	}
	getBuiltinPolicy(policyName) {
		return this.builtinMap.get(policyName)?.source;
	}
	registerCustomPolicy(sessionKey, policyName, source) {
		const check = this.checkSpec(source);
		if (!check.ok) return check;
		let map = this.customPolicies.get(sessionKey);
		if (map === void 0) {
			map = /* @__PURE__ */ new Map();
			this.customPolicies.set(sessionKey, map);
		}
		map.set(policyName, source);
		return check;
	}
	resolvePolicySource(sessionKey, nameOrSource) {
		const trimmed = nameOrSource.trim();
		const custom = this.customPolicies.get(sessionKey)?.get(trimmed);
		if (custom !== void 0) return {
			name: trimmed,
			source: custom
		};
		const builtin = this.builtinMap.get(trimmed);
		if (builtin !== void 0) return {
			name: builtin.name,
			source: builtin.source
		};
		if (trimmed.includes("pack ") && trimmed.includes("rule ")) return {
			name: "inline",
			source: trimmed
		};
		throw new LiwenEvalError(`Unknown policy "${trimmed}". Built-in policies: ${[...this.builtinMap.keys()].join(", ")}`, "LIWENEVAL_POLICY_NOT_FOUND");
	}
	checkSpec(specSrc) {
		const env = parseEnvelope(this.kernel.liweneval_check_spec(specSrc), "liweneval_check_spec");
		if (env.ok && env.data) return {
			ok: true,
			pack_name: env.data.pack_name,
			rule_count: env.data.rule_count,
			rules: env.data.rules,
			warnings: env.data.warnings ?? [],
			formatted_warnings: env.data.formatted_warnings ?? [],
			diagnostics: []
		};
		return {
			ok: false,
			warnings: [],
			diagnostics: env.error?.diagnostics ?? [],
			formatted: env.error?.formatted ?? [],
			message: env.error?.message ?? "Compilation failed"
		};
	}
	verifyTrace(specSrc, trace, opts) {
		const payload = {
			spec_src: specSrc,
			trace,
			options: {
				...opts?.fuel === void 0 ? {} : { fuel: opts.fuel },
				...opts?.explainPass === void 0 ? {} : { explain_pass: opts.explainPass }
			}
		};
		const data = unwrapEnvelope(this.kernel.liweneval_verify(JSON.stringify(payload)), "liweneval_verify");
		const failed = data.verdicts.filter((v) => !v.passed).map((v) => v.rule_name);
		return {
			passed: failed.length === 0,
			failed_rules: failed,
			verdicts: data.verdicts
		};
	}
	gradeTrace(trace, opts) {
		const payload = {
			trace,
			graders: opts ?? {}
		};
		return unwrapEnvelope(this.kernel.liweneval_grade_trace(JSON.stringify(payload)), "liweneval_grade_trace");
	}
	diffTraces(baseline, candidate, granularity = "ExactArgs") {
		return unwrapEnvelope(this.kernel.liweneval_diff(JSON.stringify({
			baseline,
			candidate,
			granularity
		})), "liweneval_diff");
	}
	compareStats(input) {
		return unwrapEnvelope(this.kernel.liweneval_stats_full(JSON.stringify(input)), "liweneval_stats_full");
	}
	simulateChaos(input) {
		return unwrapEnvelope(this.kernel.liweneval_chaos_simulate(JSON.stringify(input)), "liweneval_chaos_simulate");
	}
	listChaosPresets() {
		return unwrapEnvelope(this.kernel.liweneval_chaos_presets(), "liweneval_chaos_presets").presets;
	}
	applyChaosFault(fault, output) {
		return unwrapEnvelope(this.kernel.liweneval_chaos_apply(JSON.stringify({
			fault,
			output
		})), "liweneval_chaos_apply").output;
	}
	importTrace(raw, format = "auto", jsonl = false) {
		return unwrapEnvelope(this.kernel.liweneval_import_trace(JSON.stringify({
			raw,
			format,
			jsonl
		})), "liweneval_import_trace").traces;
	}
	canonicalizeTrace(trace, config) {
		return unwrapEnvelope(this.kernel.liweneval_canonicalize_trace(JSON.stringify({
			trace,
			...config === void 0 ? {} : { config }
		})), "liweneval_canonicalize_trace").trace;
	}
	redactText(text) {
		return unwrapEnvelope(this.kernel.liweneval_redact_text(text), "liweneval_redact_text").text;
	}
	renderReport(input) {
		return unwrapEnvelope(this.kernel.liweneval_render_report(JSON.stringify(input)), "liweneval_render_report").content;
	}
	createMonitor(specSrc) {
		const created = unwrapEnvelope(this.kernel.liweneval_monitor_create(specSrc), "liweneval_monitor_create");
		let disposed = false;
		const kernel = this.kernel;
		const monitorSet = this.liveMonitors;
		const ensureAlive = () => {
			if (disposed) throw new LiwenEvalError("Monitor handle has already been disposed", "LIWENEVAL_KERNEL_ERROR");
			return created.handle;
		};
		const handle = {
			handle: created.handle,
			packName: created.pack_name,
			rules: created.rules,
			feed(event) {
				const h = ensureAlive();
				return unwrapEnvelope(kernel.liweneval_monitor_feed(h, JSON.stringify(event)), "liweneval_monitor_feed");
			},
			probe(proposedEvent) {
				const h = ensureAlive();
				return unwrapEnvelope(kernel.liweneval_monitor_probe(h, JSON.stringify(proposedEvent)), "liweneval_monitor_probe");
			},
			finish() {
				const h = ensureAlive();
				return unwrapEnvelope(kernel.liweneval_monitor_finish(h), "liweneval_monitor_finish");
			},
			dispose() {
				if (disposed) return;
				disposed = true;
				monitorSet.delete(handle);
				try {
					kernel.liweneval_monitor_destroy(created.handle);
				} catch {}
			}
		};
		this.liveMonitors.add(handle);
		return handle;
	}
	recordSessionEvent(sessionKey, event) {
		return this.recorder.recordEvent(sessionKey, event);
	}
	proposeToolCallEvent(sessionKey, toolName, args, callId) {
		return this.recorder.proposeToolCallEvent(sessionKey, toolName, args, callId);
	}
	recordDenial(sessionKey, record) {
		this.recorder.recordDenial(sessionKey, record);
	}
	getDenials(sessionKey) {
		return this.recorder.getDenials(sessionKey);
	}
	getSessionTrace(sessionKey) {
		return this.recorder.getTrace(sessionKey);
	}
	getSessionSummary(sessionKey) {
		return this.recorder.getSummary(sessionKey);
	}
	getSessionPolicies(sessionKey) {
		return this.recorder.getPolicies(sessionKey);
	}
	setSessionPolicies(sessionKey, policyNames) {
		this.recorder.setPolicies(sessionKey, policyNames);
	}
	getSessionGuardMode(sessionKey, fallback) {
		return this.recorder.getGuardMode(sessionKey, fallback);
	}
	setSessionGuardMode(sessionKey, mode) {
		this.recorder.setGuardMode(sessionKey, mode);
	}
	resetSession(sessionKey) {
		this.recorder.reset(sessionKey);
		this.customPolicies.delete(sessionKey);
	}
	listSessions() {
		return this.recorder.listSummaries();
	}
};
/**
* Cordis async plugin entry point (loads the precompiled MoonBit ESM kernel once).
*/
async function apply(ctx, config) {
	new LiwenEvalService(ctx, config, await loadKernelModule());
}
export { name as a, SessionRecorder as c, inject as i, loadBuiltinPolicies as l, LiwenEvalService as n, KERNEL_EXPORTS as o, apply as r, loadKernelModule as s, Config as t };

//# sourceMappingURL=service-7c4f3e04.js.map