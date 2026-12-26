import { i as PromptConfigSchema, u as resolvePromptConfig } from "./config-c3095d50.js";
// src/prompt.ts
const name = "liweneval-prompt";
const inject = ["systemPrompt"];
const Config = PromptConfigSchema;
const GUIDANCE_SECTION_NAME = "liweneval:verification-guidance";
const STATIC_LIWENEVAL_GUIDANCE = [
	"## Trajectory verification & eval (LIWENEVAL)",
	"",
	"This workspace provides deterministic FO-LTLf+P trajectory verification, RV-LTLf runtime guardrails, MCP chaos simulation, and cluster-aware statistical regression checks.",
	"",
	"1. If a tool call is denied by a `LIWENEVAL guardrail`, read the cited witness steps and satisfy the prerequisite (for example, `read` the file before calling `edit`, or avoid repeating identical failing calls) rather than retrying verbatim.",
	"2. Use `liweneval_check_spec`, `liweneval_verify`, and `liweneval_grade` to audit policies and trajectories; omit `trace_path` to inspect the current session.",
	"3. Use `liweneval_diff` for Patience trajectory comparisons, `liweneval_chaos` for order-invariant MCP fault simulations, and `liweneval_compare` for task-clustered A/B gates."
].join("\n");
function apply(ctx, config) {
	const resolved = resolvePromptConfig(config);
	ctx.effect(() => ctx.systemPrompt.section({
		name: GUIDANCE_SECTION_NAME,
		order: resolved.order,
		interpolate: false,
		text: STATIC_LIWENEVAL_GUIDANCE
	}));
}
export { Config, GUIDANCE_SECTION_NAME, STATIC_LIWENEVAL_GUIDANCE, apply, inject, name };

//# sourceMappingURL=prompt.js.map