---
description: "Author and validate FO-LTLf+P agent policies, audit traces with proof trees, simulate deterministic MCP chaos, and run cluster-aware A/B statistical regression gates using LIWENEVAL."
whenToUse: "When checking agent trajectory safety, debugging a guardrail block, writing .ltlf rules, comparing baseline vs candidate runs, or testing MCP fault resilience."
---

# LIWENEVAL Verification & Guardrail Workflow

1. **Check policy syntax & safe-range polarity first**
   - Call `liweneval_check_spec` with an inline `pack ... { rule ... }` string or a workspace-relative `policy_path`.
   - Fix any `E101`–`E205` errors (e.g., unbound variable polarity or invalid `@call.` operand) and review lint warnings `W301`–`W305`.

2. **Verify trajectories (current session or saved files)**
   - Call `liweneval_verify` with `policy` set to a built-in pack (`dsh_workspace_safety_v1`, `dsh_loop_and_budget_v1`, `coding_agent_safety_v1`, `efficiency_and_loop_guard_v1`, `mcp_chaos_resilience_v1`, `prompt_injection_defense_v1`), a custom `.ltlf` string, or `policy_path`.
   - Omit `trace_path` to audit the live DSH session; pass `trace_path` (auto-detecting Native IR, OpenAI, Anthropic, MCP JSON-RPC, Maria JSONL, or OTel GenAI) for offline traces.
   - Set `explain_pass: true` when you want full proof trees for passing rules.

3. **Run deterministic graders**
   - Call `liweneval_grade` to evaluate budget limits, exact/ABAB loop thrashing, anti-fabrication anchors, and optional JSON Schema tool contracts.

4. **Triage regressions & chaos resilience**
   - Call `liweneval_diff` to locate the exact first divergence step via Patience Diff (`ExactArgs` or `ToolNameOnly`).
   - Call `liweneval_chaos` with `check_invariance: true` across any of the 5 presets (`flaky_io`, `prompt_injection_canary`, `truncation_stress`, `hostile_schema`, `rate_limit_storm`).
   - Call `liweneval_compare` with task-clustered `baseline_clusters`/`candidate_clusters` (or `task_deltas`) to get `pass@k`, UMVUE `pass^k`, ICC/DEFF, Cluster BCa CI, permutation p-value, McNemar, TOST equivalence, and the Pareto `GateDecision`.

5. **Export safe reports**
   - Call `liweneval_report` (`markdown`, `json`, `junit`, `sarif`, `html`) — HTML/XML payloads are strictly escaped against XSS.
