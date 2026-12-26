# LIWENEVAL-dsh — 接口契约与工具协议

## 1. MoonBit ESM 内核 FFI 契约（18 导出函数）

所有导出函数均为同步纯函数或句柄池方法，返回版本化 JSON 信封：

- 成功：`{ "schema_version": 1, "ok": true, "data": ... }`
- 失败：`{ "schema_version": 1, "ok": false, "error": { "kind": string, "message": string, "diagnostics": Diagnostic[] } }`

| # | 导出符号 | 入参 | 说明 |
| --- | --- | --- | --- |
| 1 | `liweneval_version()` | 无 | 返回 `engine_version`、`kernel_api_version` 与能力清单 |
| 2 | `liweneval_check_spec(spec_src)` | `string` | 编译与静态极性检查，返回 `pack_name`、`rules`、`warnings` 与 `formatted_diagnostics` |
| 3 | `liweneval_verify(req_json)` | `{ spec_src, trace, options?: { fuel?, explain_pass? } }` | 批量评估全部规则，返回 `EvalVerdict[]`（含证明树与 `NearMiss`） |
| 4 | `liweneval_diff(req_json)` | `{ baseline, candidate, granularity?: "ExactArgs" \| "ToolNameOnly" }` | 结构化 Patience 轨迹差分 |
| 5 | `liweneval_compare_stats(req_json)` | `{ task_deltas, seed?, bootstrap_resamples?, alpha? }` | 轻量配对统计对比（兼容原 Wasm 契约） |
| 6 | `liweneval_chaos_simulate(req_json)` | `{ policy?, preset?, seed?, calls[] }` | 确定性 MCP 混沌会话模拟与账本输出 |
| 7 | `liweneval_monitor_create(spec_src)` | `string` | 创建有状态多规则监控会话，返回 `{ handle, pack_name, rule_count, rules, warnings }` |
| 8 | `liweneval_monitor_feed(handle, event_json)` | `(number, string)` | 喂入已确认 `TraceEvent`，推进每条规则的 `OnlineMonitor` 并追加历史事件 |
| 9 | `liweneval_monitor_probe(handle, event_json)` | `(number, string)` | **非破坏性投机前瞻**：对 `[...history, proposed]` 评估各规则，不修改会话状态 |
| 10 | `liweneval_monitor_finish(handle)` | `number` | 将未决规则结算为精确离线 `EvalVerdict[]` |
| 11 | `liweneval_monitor_destroy(handle)` | `number` | 释放句柄（幂等，重复调用安全） |
| 12 | `liweneval_import_trace(req_json)` | `{ raw, format?: TraceFormat, jsonl?: boolean }` | 支持 6 格式 + `AutoDetect` 解析 JSON / JSONL 并返回 `Trace[]` |
| 13 | `liweneval_redact_text(text)` | `string` | 脱敏 `sk-`、`ghp_`、`AKIA`、`Bearer ` 等秘密 |
| 14 | `liweneval_canonicalize_trace(req_json)` | `{ trace, config? }` | 秘密脱敏 + UUID 等价替换 + 路径前缀规范化 |
| 15 | `liweneval_grade_trace(req_json)` | `{ trace, graders?: { budget?, loop?, anti_fabrication?, tool_contracts? } }` | 运行 4 个确定性 Grader 与 `BuiltinSchemaValidator` |
| 16 | `liweneval_stats_full(req_json)` | `{ baseline_clusters?, candidate_clusters?, task_deltas?, k?, alpha?, power?, equivalence_margin?, max_cost_ratio?, cost_ratio_increase?, has_critical_safety_violation?, b_regressions?, c_fixes?, p_values?, resamples?, seed? }` | 全量聚类感知统计套件与 Pareto 门禁 |
| 17 | `liweneval_render_report(req_json)` | `{ kind: "verdicts" \| "diff" \| "compare", format: "ansi" \| "markdown" \| "json" \| "junit" \| "sarif" \| "html", payload }` | 调用上游报告渲染器输出安全转义文本 |
| 18 | `liweneval_chaos_apply(req_json)` | `{ fault, output }` | 对工具输出应用 `apply_fault_to_output`（含安全 UTF-8 截断、金丝雀注入、Schema 漂移等） |

另外提供 `liweneval_chaos_presets()` 返回内置 5 个混沌预设名称与说明（若需要计数可扩展至 19 导出）。

## 2. `ctx.liweneval` 服务契约

```ts
export interface LiwenEvalService {
  readonly version: string
  listBuiltinPolicies(): readonly BuiltinPolicyInfo[]
  getBuiltinPolicy(name: string): string | undefined
  checkSpec(specSrc: string): CheckSpecResult
  verifyTrace(specSrc: string, trace: Trace, opts?: VerifyOptions): VerifyResult
  gradeTrace(trace: Trace, opts?: GradeOptions): GradeResult
  diffTraces(baseline: Trace, candidate: Trace, granularity?: DiffGranularity): TraceDiff
  compareStats(input: StatsFullInput): StatsFullResult
  simulateChaos(input: ChaosSimulateInput): ChaosSimulateResult
  applyChaosFault(fault: unknown, output: unknown): unknown
  importTrace(raw: string, format?: TraceFormatName, jsonl?: boolean): Trace[]
  canonicalizeTrace(trace: Trace, config?: RedactionConfigInput): Trace
  redactText(text: string): string
  renderReport(input: RenderReportInput): string
  // Live session recorder & guardrail state
  getSessionSnapshot(sessionKey: string): SessionTraceSnapshot | undefined
  getOrCreateSessionTrace(sessionKey: string, model?: string): Trace
  resetSession(sessionKey: string): void
  setSessionGuardMode(sessionKey: string, mode: GuardMode): void
  getSessionGuardMode(sessionKey: string): GuardMode
  setSessionPolicies(sessionKey: string, policyNames: string[]): void
  listSessions(): readonly SessionSummary[]
}
```

## 3. 模型工具契约（7 个工具，`liweneval-dsh/tools`）

| 工具名 | 并发安全 | 核心参数 | 输出要点 |
| --- | --- | --- | --- |
| `liweneval_check_spec` | 是 | `spec`（inline `.ltlf` 或 `policy_path`） | `ok`、`pack_name`、`rules[]`、`warnings[]`、`diagnostics[]`、`formatted` |
| `liweneval_verify` | 是 | `policy`（预设名/inline）、`policy_path?`、`trace_path?`（省略则使用当前会话）、`format?`、`fuel?`、`explain_pass?` | `passed`、`failed_rules`、`verdicts[]`（紧凑文本渲染含 Proof/NearMiss） |
| `liweneval_grade` | 是 | `trace_path?`（省略则使用当前会话）、`max_steps?`、`max_tokens?`、`max_errors?`、`max_cost_usd?`、`max_consecutive?`、`detect_abab?`、`anchor_tokens?`、`tool_schemas?` | `passed`、`results[]`（含违例步骤与原因） |
| `liweneval_diff` | 是 | `baseline_path`、`candidate_path?`（省略则使用当前会话）、`granularity?`、`redact?` | `first_divergence_seq`、`delta_steps/tokens/cost_usd/errors`、`entries[]` |
| `liweneval_compare` | 是 | `input_path?`、`task_deltas?`、`baseline_clusters?`、`candidate_clusters?`、`k?`、`alpha?`、`equivalence_margin?`、`bootstrap_resamples?`、`seed?` | `gate_decision`、`ci`、`p_value`、`mde_80`、`icc`、`deff`、`pass_at_k`、`pass_pow_k`、`mcnemar?`、`tost_equivalent?` |
| `liweneval_chaos` | 是 | `preset?`（5 选 1）、`policy?`、`seed?`、`calls[]`、`check_invariance?` | `phase`、`ledger[]`、`order_invariant?` |
| `liweneval_report` | `output_path` 为空时是 | `kind`（`verdicts`/`diff`/`compare`）、`format`（`markdown`/`json`/`junit`/`sarif`/`html`/`ansi`）、`policy?`、`policy_path?`、`trace_path?`、`baseline_path?`、`candidate_path?`、`input_path?`、`output_path?` | 渲染后的文本（若提供 `output_path`，经 `path-guard` 校验后写入工作区并返回字节数与路径） |

## 4. 斜杠命令契约（8 个命令，`liweneval-dsh/commands`，0 模型 token）

- `/eval-status` — 查看当前会话录制统计、护栏模式、活跃策略与最近拦截/告警摘要。
- `/eval-verify [preset_or_rel_path]` — 立即验证当前会话轨迹（默认当前活跃策略）。
- `/eval-grade` — 对当前会话执行预算、循环震荡与反幻觉 Grader。
- `/eval-policy [list | show <name> | mode <off|shadow|enforce> | use <preset1,preset2> | load <rel_path>]` — 查询或热切换当前会话的策略与护栏模式。
- `/eval-diff <baseline_rel_path> [candidate_rel_path]` — 对两份轨迹（或历史轨迹 vs 当前会话）执行 Patience Diff。
- `/eval-compare <input_json_rel_path>` — 从工作区 JSON 文件运行聚类感知统计门禁。
- `/eval-chaos <preset> [seed]` — 执行内置混沌预设快速模拟并校验顺序无关哈希不变量。
- `/eval-export [output_rel_path] [json|markdown|html|sarif|junit]` — 将当前会话导出为脱敏规范化轨迹或安全报告（默认 `.liweneval/session-export.<ext>`）。

## 5. 配置 Schema（`@deepseek-ai/schemastery`）

- `service`: `maxSessions` (32), `maxEventsPerSession` (2000), `maxFieldChars` (8192), `redactSecrets` (true), `defaultFuel` (500000), `defaultPolicies` (`['dsh_workspace_safety_v1', 'dsh_loop_and_budget_v1']`), `toolAliases` (`{}`).
- `guard`: `enabled` (true), `enforcement` (`'shadow' | 'enforce' | 'off'`, 默认 `'shadow'`), `policies` (`[]` 表示沿用 `service.defaultPolicies`), `skipTools` (`[]`), `probeTimeoutMs` (2000), `maxDenialHistory` (50), `maxReasonChars` (1200).
- `tools`: `toolTimeoutMs` (15000), `defaultFuel` (500000), `maxOutputChars` (16000), `maxFileBytes` (4194304).
- `commands`: `defaultExportDir` (`'.liweneval'`), `defaultExportFormat` (`'markdown'`).
- `prompt`: `order` (630).
- `chaos-hook`: `enabled` (false), `preset` (`'flaky_io'`), `seed` (`42`), `targetTools` (`[]`).

## 6. 错误分类（`LiwenEvalErrorCode`）

`LIWENEVAL_KERNEL_UNAVAILABLE` | `LIWENEVAL_KERNEL_ERROR` | `LIWENEVAL_COMPILE_ERROR` | `LIWENEVAL_TRACE_INVALID` | `LIWENEVAL_POLICY_NOT_FOUND` | `LIWENEVAL_WORKSPACE_REQUIRED` | `LIWENEVAL_PATH_OUTSIDE_WORKSPACE` | `LIWENEVAL_FILE_TOO_LARGE` | `LIWENEVAL_GUARDRAIL_VIOLATION` | `LIWENEVAL_CHAOS` | `LIWENEVAL_INVALID_ARGUMENT`。

## 7. Token 与 KV-Cache 体验保证

- `liweneval-prompt`：单段常量（约 120 tokens），`interpolate: false`，前缀字节恒定，永不破坏模型 KV-Cache。
- 7 个工具的 Schema 稳定且输出有界（`maxOutputChars` 截断），避免大轨迹 JSON 撑爆上下文窗口。
- 所有人类交互排查优先走 0 模型 token 的 `/eval-*` 斜杠命令。
