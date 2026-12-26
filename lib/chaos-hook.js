import { s as resolveChaosHookConfig, t as ChaosHookConfigSchema } from "./config-c3095d50.js";
import { n as describeError } from "./errors-55db69e0.js";
import { sessionKeyOf } from "./guard.js";
// src/chaos-hook.ts
const name = "liweneval-chaos-hook";
const inject = ["liweneval", "tools"];
const Config = ChaosHookConfigSchema;
function apply(ctx, config) {
	const resolved = resolveChaosHookConfig(config);
	if (!resolved.enabled || resolved.targetTools.length === 0) return;
	if (typeof ctx.tools?.guard !== "function") throw new Error("liweneval-dsh/chaos-hook requires ctx.tools.guard() from DSH >= 0.2.2.");
	const logger = ctx.logger("liweneval:chaos");
	const targets = new Set(resolved.targetTools);
	const historyBySession = /* @__PURE__ */ new Map();
	const dispose = ctx.tools.guard((exec) => {
		if (exec?.signal?.aborted === true) return void 0;
		const tool = exec?.name;
		if (typeof tool !== "string" || !targets.has(tool)) return void 0;
		const sessionKey = sessionKeyOf(exec.agent?.session);
		let calls = historyBySession.get(sessionKey);
		if (calls === void 0) {
			calls = [];
			historyBySession.set(sessionKey, calls);
		}
		calls.push({
			task_id: sessionKey,
			method: "tools/call",
			tool,
			args: exec.arguments ?? {}
		});
		try {
			const sim = ctx.liweneval.simulateChaos({
				preset: resolved.preset,
				seed: resolved.seed,
				calls
			});
			const last = sim.ledger[sim.ledger.length - 1];
			const fault = last?.["applied_fault"];
			if (fault === void 0 || fault === "PassThrough") return void 0;
			const hashHex = typeof last?.["hash_hex"] === "string" ? last["hash_hex"] : "0000000000000000";
			const ruleId = typeof last?.["matched_rule_id"] === "string" ? last["matched_rule_id"] : resolved.preset;
			const reason = `LIWENEVAL deterministic chaos fault (${ruleId}, hash=${hashHex}): ${JSON.stringify(fault)}`;
			logger.warn("injected chaos fault on %s (%s)", tool, hashHex);
			return {
				reason,
				info: {
					name: ruleId,
					code: "LIWENEVAL_CHAOS",
					reason
				}
			};
		} catch (err) {
			logger.warn("chaos simulation failed: %s", describeError(err));
			return;
		}
	});
	ctx.effect(() => () => {
		dispose();
		historyBySession.clear();
	});
}
export { Config, apply, inject, name };

//# sourceMappingURL=chaos-hook.js.map