# LIWENEVAL-dsh — DSH 插件规范与功能扩展设计

## 1. Cordis Bundle 清单与行布局

包名：`liweneval-dsh`，协议：`Apache-2.0`，兼容性：`node >= 20`，`dsh >= 0.2.2 < 0.3.0`，`@deepseek-ai/cordis ~4.1.0`。

`package.json` 声明 `dsh.bundle.patch: "./cordis.patch.yml"`。所有组件均通过 `insert:` 挂载且以 `liweneval-` 前缀命名，每行可独立禁用或覆盖配置：

| Row ID | Subpath Export | 默认状态 | 依赖服务 (`inject`) | 职责 |
| --- | --- | --- | --- | --- |
| `liweneval-engine` | `liweneval-dsh/service` | 启用 | `[]` | 注册 `ctx.liweneval` 服务：内核懒加载、有界会话轨迹池、内置策略加载器、所有验证/评分/差分/统计/混沌/报告 API |
| `liweneval-guard` | `liweneval-dsh/guard` | 启用（`shadow`） | `['liweneval', 'tools']` | 监听 `session/event` 与 `tools/result` 录制轨迹，在 `tools.guard()` 执行投机式 RV-LTLf 前瞻监控 |
| `liweneval-tools` | `liweneval-dsh/tools` | 启用 | `['liweneval', 'tools', 'workingDirectory']` | 注册 7 个有界、可重放呈现的模型工具 |
| `liweneval-commands` | `liweneval-dsh/commands` | 启用 | `['commands', 'liweneval', 'workingDirectory']` | 注册 8 个零模型 token 的人类斜杠命令 |
| `liweneval-prompt` | `liweneval-dsh/prompt` | 启用 | `['systemPrompt']` | 注册 1 段 `interpolate: false` 静态系统提示词（`order: 630`） |
| `liweneval-skill` | `liweneval-dsh/skill` | 启用 | `[]`（`ctx.inject(['skills'])`） | 可选挂载 `skills/liweneval-verify/SKILL.md` |
| `liweneval-chaos-hook` | `liweneval-dsh/chaos-hook` | **禁用** | `['liweneval', 'tools']` | 仅在评测/混沌测试场景显式启用的确定性工具故障注入钩子 |

## 2. 上游能力之外的功能扩展（Extensions）

相对于 `LIWENEVAL` 仓库原有 6 个导出函数的 Wasm 桥接，本插件在 `plugin/kernel` 与 TS 宿主层**系统性扩展**了以下能力：

1. **有状态 RV-LTLf 监控会话池（Stateful `MonitorSession`）**
   - 原 Wasm 桥接无流式监控 API。
   - 扩展后支持 `monitor_create` / `monitor_feed` / `monitor_probe` / `monitor_finish` / `monitor_destroy`。
   - **投机式前瞻校验 `monitor_probe(handle, proposed_event_json)`**：在不污染会话状态的前提下，临时将即将派发的 `ToolCall` 事件拼入前缀求值，实现真正的**事前拦截**（如阻断 `rm -rf /`、未先 `read` 就 `edit`、金丝雀注入后 `bash` 外发、`repeat_same_call` 死循环与超预算调用），且在 DSH 拒绝后仍能保持历史轨迹纯净。
2. **全 6 格式轨迹导入、秘密脱敏与规范化导出**
   - 新增 `import_trace`（支持 `AutoDetect` 与全部 6 种格式，兼容 JSON 与多行 JSONL）、`redact_text` 与 `canonicalize_trace`（秘密脱敏 + UUID 等价替换 + 路径前缀规范化）。
3. **4 个内置 Grader 与 JSON Schema 校验**
   - 新增 `grade_trace`，一次调用返回 `grade_budget`、`grade_loop_thrashing`、`grade_anti_fabrication` 以及基于 `BuiltinSchemaValidator` 的 `grade_tool_contracts` 评分结果。
4. **全量聚类感知统计套件与 Pareto 门禁**
   - 原 Wasm 桥接仅接收 `task_deltas[]` 计算简单 BCa + 置换 + MDE。
   - 扩展新增 `stats_full`，支持原始 `TaskCluster[]` 对输入，一站式输出：`pass@k`、UMVUE/Plug-in `pass^k`、`AnalyticClusterStats`（ICC/DEFF/SE/`effective_n`）、Cluster BCa CI（含退化回退）、Wilson 与 Clopper-Pearson CI、配对置换检验、Exact/Mid-p/CC McNemar、BH FDR、Holm FWER、MDE、`tasks_needed_for_margin`、TOST 等效性判定以及 `GateDecision` Pareto 门禁。
5. **多格式安全报告渲染器**
   - 新增 `render_report`，直接调用上游 `zhanshishan/liweneval/report` 渲染 `verdicts`、`diff`、`compare` 为 `ansi`/`markdown`/`json`/`junit`/`sarif`/`html`。
6. **混沌预设查询与载荷故障改写**
   - 新增 `chaos_presets` 与 `chaos_apply`，将全部 5 种内置混沌预设（`flaky_io`、`prompt_injection_canary`、`truncation_stress`、`hostile_schema`、`rate_limit_storm`）与 `apply_fault_to_output` 暴露给 JS 宿主与可选 `chaos-hook`。
7. **DSH 原生策略包与工具别名映射（`toolAliases`）**
   - 除了内置 `LIWENEVAL` 经典 4 策略包外，新增面向 DSH 真实工具名的 2 套内置策略包：
     - `dsh_workspace_safety_v1.ltlf`：覆盖 `edit`/`write`/`apply_patch` 须先成功 `read`、禁止破坏性 `bash` 命令（`rm -rf /`、`git push --force`、`git reset --hard`）。
     - `dsh_loop_and_budget_v1.ltlf`：覆盖相同参数连续重试 3 次、同工具连续调用 8 次、以及默认步数/token/错误预算限制。
   - 同时支持配置 `toolAliases`（例如 `{ "read": "read_file", "edit": "edit_file", "bash": "shell_exec" }`），允许用户在 DSH 中零修改复用已有 `coding_agent_safety_v1` 等通用 `.ltlf` 策略。
8. **DSH 会话事件到 Canonical Trace IR 的无损实时录制**
   - 详见第 3 节。

## 3. DSH `session/event` 到 Canonical Trace IR 映射规范

遵循 `@deepseek-ai/dsh-session` 的 `SessionEventMap` 精确类型定义：

| DSH `session/event.type` | Canonical `EventKind` | 关键字段映射与边界处理 |
| --- | --- | --- |
| `system/message` | `SystemPrompt` | 提取 `data.message.content` 中的文本块拼接；受 `maxFieldChars` 截断并脱敏 |
| `user/message` | `UserPrompt` | 提取 `data.content` 文本块拼接；脱敏 |
| `assistant/message` | `LlmTurn` | `text` / `reasoning` 提取自 `data.message.content`；`prompt_tokens` / `completion_tokens` / `cached_tokens` 提取自 `data.usage`（兼容 `inputTokens`/`outputTokens`/`cacheReadTokens` 或缺省 `0`）；`finish_reason` 映射自 `data.interrupted ? "interrupted" : "stop"` |
| `tool/call` | `ToolCall` | `call_id = data.callId`；`tool = applyAlias(data.name)`；`args = safeJsonParse(data.arguments)`（解析失败时包装为 `{ "_raw": truncatedText }` 不抛错）；同时记录原始调用 ID |
| `tool/result` | `ToolResult` | `call_id = data.message.callId`；`tool` 从 `callId` 映射或 `data.message.name` 补全；`status` 映射：`isError === false` -> `Ok`，`data.error.code === 'LIWENEVAL_CHAOS'` -> `ChaosInjected`，`data.error.code === 'TIMEOUT'` -> `Timeout`，`data.error.code === 'PERMISSION_DENIED'` -> `PermissionDenied`，其余错误 -> `ToolError`；`output` 归一化为 JSON 对象（含 `text` 字段便于正则/金丝雀规则匹配） |
| `turn/end` | `AgentFinish` | 仅当需要闭合轨迹快照时生成（`reason.kind` 映射到 `Success` / `GracefulAbort` / `Failed`）；在多轮交互会话中，**实时前缀评估**会在每次快照时动态附加虚拟/最新状态而不破坏后续轮次 |

**seq 单调性保证**：`SessionRecorder` 为每个会话维护严格递增的 `nextSeq = 0, 1, 2, ...` 与单调 `timestamp_ms`，满足 `TraceIndex::build` 对 `NonMonotonicSeq` 的硬性要求。

**Guardrail 与 Recorder 的时序配合**：
- 当 `tools.guard(exec)` 触发时，先检查 `exec.signal.aborted`（取消优先于策略，避免误归因）。
- 构造候选 `ToolCall` 事件（`seq = nextSeq`，不修改 recorder 状态）。
- 通过 `kernel.liweneval_monitor_probe` 依次对活跃规则进行前瞻校验（支持跳过 `skipTools` 中的工具）。
- 若命中违例且 `enforcement === 'shadow'`：记录 `shadowDenials` 统计与日志，返回 `undefined`（放行）。
- 若命中违例且 `enforcement === 'enforce'`：记录 `enforcedDenials` 统计与日志，并返回 `{ reason, info: { name: 'LiwenEvalGuardrailError', code: 'LIWENEVAL_GUARDRAIL_VIOLATION', reason } }`。
- 若 `tools.guard()` 在旧版 DSH 宿主上不可用：当 `enforcement === 'enforce'` 时明确抛出可读错误阻止静默降级；当 `enforcement === 'shadow'` 时降级监听 `tools/pre-execute` 仅做观测。

## 4. `liweneval-chaos-hook` 安全边界

- 默认 `disabled: true`。
- 仅拦截 `targetTools` 白名单（默认空数组 `[]`，不猜测任何工具名）。
- 使用 `McpChaosMachine` 基于 `(policy.seed, task_id, method_name, tool_name, occurrence, canonical_args)` 的顺序无关路径哈希确定性调度故障。
- 命中拒绝类故障（`InjectJsonRpcError` / `InjectToolError` / `FlakyCircuit` / `RateLimitBurst`）时通过 `ctx.tools.guard()` 返回带 `code: 'LIWENEVAL_CHAOS'` 的拒绝信息，使 `session/event` 录制器自动将其标记为 `ChaosInjected`，从而与 `mcp_chaos_resilience_v1.ltlf` 形成闭环！
- 绝不在默认安装状态下随机注入故障。

## 5. 多语言、图标与零构建分发

- `icon.svg`：LIWENEVAL 矢量图标（与 `liwenscip-dsh` 同规格）。
- `locale/*.json`：`en`、`zh`、`ja`、`de`、`es`、`fr`、`pt`、`ru`（包级元数据）以及 `locale/{service,guard,tools,commands,prompt,skill,chaos-hook}/{en,zh}.json`（组件级元数据）。
- `skills/liweneval-verify/SKILL.md`：随包分发的模型/用户双向可调用技能。
- `lib/*.js`、`lib/*.d.ts`、`runtime/liweneval-kernel.mjs` 提交至 GitHub，确保 `dsh plugin --profile web add github:wenhuang2333/LIWENEVAL-dsh` **零编译直装**。
