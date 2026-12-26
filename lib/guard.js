import { l as resolveGuardConfig, r as GuardConfigSchema } from "./config-c3095d50.js";
import { n as describeError } from "./errors-55db69e0.js";
// src/guard.ts
const name = "liweneval-guard";
const inject = ["liweneval", "tools"];
const Config = GuardConfigSchema;
function apply(ctx, config) {
	const resolved = resolveGuardConfig(config);
	if (!resolved.enabled) return;
	const logger = ctx.logger("liweneval:guard");
	const skipTools = new Set(resolved.skipTools);
	const monitorCache = /* @__PURE__ */ new Map();
	const canGuard = typeof ctx.tools?.guard === "function";
	if (!canGuard && resolved.enforcement === "enforce") throw new Error("liweneval-dsh/guard: enforcement \"enforce\" requires ctx.tools.guard() from DeepSeek Harness >= 0.2.2. Upgrade DSH or set enforcement: shadow.");
	const disposeCached = (sessionKey) => {
		const entry = monitorCache.get(sessionKey);
		if (entry === void 0) return;
		monitorCache.delete(sessionKey);
		for (const item of entry.handles) item.handle.dispose();
	};
	const disposeAllCached = () => {
		for (const key of [...monitorCache.keys()]) disposeCached(key);
	};
	const effectivePoliciesFor = (sessionKey) => {
		const sessionPolicies = ctx.liweneval.getSessionPolicies(sessionKey);
		if (resolved.policies.length > 0 && sameStringArray(sessionPolicies, ctx.liweneval.defaultPolicies)) return resolved.policies;
		return sessionPolicies;
	};
	const syncMonitors = (sessionKey) => {
		const policyNames = effectivePoliciesFor(sessionKey);
		if (policyNames.length === 0) {
			disposeCached(sessionKey);
			return;
		}
		const signature = policyNames.join("\0");
		let cached = monitorCache.get(sessionKey);
		const events = ctx.liweneval.getSessionTrace(sessionKey)?.events ?? [];
		if (cached === void 0 || cached.signature !== signature || events.length < cached.fedCount) {
			disposeCached(sessionKey);
			const handles = [];
			for (const pName of policyNames) try {
				const { name: resolvedName, source } = ctx.liweneval.resolvePolicySource(sessionKey, pName);
				handles.push({
					name: resolvedName,
					handle: ctx.liweneval.createMonitor(source)
				});
			} catch (err) {
				logger.warn("failed to compile policy \"%s\": %s", pName, describeError(err));
			}
			cached = {
				signature,
				fedCount: 0,
				handles
			};
			monitorCache.set(sessionKey, cached);
		}
		while (cached.fedCount < events.length) {
			const ev = events[cached.fedCount];
			if (ev !== void 0) for (const item of cached.handles) try {
				item.handle.feed(ev);
			} catch (err) {
				logger.warn("monitor feed failed (%s): %s", item.name, describeError(err));
			}
			cached.fedCount += 1;
		}
		return cached;
	};
	ctx.on("session/event", (session, event) => {
		const key = sessionKeyOf(session);
		try {
			ctx.liweneval.recordSessionEvent(key, event);
		} catch (err) {
			logger.warn("failed to record session event: %s", describeError(err));
		}
	});
	const checkToolCall = (exec) => {
		if (exec?.signal?.aborted === true) return void 0;
		const toolName = exec?.name;
		if (typeof toolName !== "string" || skipTools.has(toolName)) return void 0;
		const key = sessionKeyOf(exec.agent?.session);
		const mode = ctx.liweneval.getSessionGuardMode(key, resolved.enforcement);
		if (mode === "off") return void 0;
		let cached;
		try {
			cached = syncMonitors(key);
		} catch (err) {
			logger.warn("failed to synchronize monitors: %s", describeError(err));
			return;
		}
		if (cached === void 0 || cached.handles.length === 0) return void 0;
		const proposed = ctx.liweneval.proposeToolCallEvent(key, toolName, exec.arguments, typeof exec.callId === "string" ? exec.callId : void 0);
		for (const item of cached.handles) {
			let probe;
			try {
				probe = item.handle.probe(proposed);
			} catch (err) {
				logger.warn("monitor probe failed (%s): %s", item.name, describeError(err));
				continue;
			}
			if (!probe.would_violate || probe.violations.length === 0) continue;
			const violation = probe.violations[0];
			const reason = formatDenialReason(item.name, violation, toolName, resolved.maxReasonChars);
			ctx.liweneval.recordDenial(key, {
				timestampMs: Date.now(),
				mode,
				policyName: item.name,
				ruleName: violation.rule_name,
				severity: violation.severity,
				toolName,
				seq: proposed.seq,
				reason
			});
			if (mode === "shadow") {
				logger.warn("[shadow] would deny tool=%s policy=%s rule=%s severity=%s", toolName, item.name, violation.rule_name, violation.severity);
				return;
			}
			logger.warn("[enforce] denied tool=%s policy=%s rule=%s severity=%s", toolName, item.name, violation.rule_name, violation.severity);
			return {
				reason,
				info: {
					name: "LiwenEvalGuardrailError",
					code: "LIWENEVAL_GUARDRAIL_VIOLATION",
					reason
				}
			};
		}
	};
	let disposeGuard;
	if (canGuard) disposeGuard = ctx.tools.guard(checkToolCall);
	else ctx.on("tools/pre-execute", async (exec, next) => {
		try {
			checkToolCall(exec);
		} catch (err) {
			logger.warn("shadow pre-execute check failed: %s", describeError(err));
		}
		return next();
	});
	ctx.effect(() => () => {
		disposeGuard?.();
		disposeAllCached();
	});
}
function sessionKeyOf(session) {
	if (typeof session === "string" && session !== "") return session;
	if (typeof session === "object" && session !== null) {
		const rec = session;
		if (typeof rec["id"] === "string" && rec["id"] !== "") return rec["id"];
		if (typeof rec["sessionId"] === "string" && rec["sessionId"] !== "") return rec["sessionId"];
	}
	return "default";
}
function sameStringArray(a, b) {
	return a.length === b.length && a.every((v, i) => v === b[i]);
}
function formatDenialReason(policyName, verdict, toolName, maxChars) {
	const steps = verdict.witness_steps.length > 0 ? verdict.witness_steps.join(",") : "n/a";
	const summary = verdict.proof?.summary ?? "temporal safety constraint violated";
	const text = `LIWENEVAL guardrail [${policyName}::${verdict.rule_name}] (${verdict.severity}) blocked tool "${toolName}". Witness steps: [${steps}]. Reason: ${summary}`;
	return text.length > maxChars ? `${text.slice(0, maxChars - 3)}...` : text;
}
export { Config, apply, inject, name, sessionKeyOf };

//# sourceMappingURL=guard.js.map