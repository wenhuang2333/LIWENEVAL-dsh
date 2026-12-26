# liweneval-dsh

[English](README.md) | 简体中文

**面向 DeepSeek Harness 的确定性 AI Agent 轨迹验证（`FO-LTLf+P`）、实时 RV-LTLf 运行时护栏、MCP 混沌模拟与聚类感知统计回归门禁插件。**

`liweneval-dsh` 将纯 MoonBit 实现的 [LIWENEVAL](https://github.com/wenhuang2333/LIWENEVAL) 引擎以预编译、零依赖 ESM 内核（`runtime/liweneval-kernel.mjs`，**19 个导出函数**）直接嵌入 DeepSeek Harness（`dsh >=0.2.2-rc.2 <0.3.0`）。安装无需外部二进制、无需联网、无需构建脚本，也无需安装 MoonBit 工具链。

## 安装

### 方式一：通过 npm 直接安装（推荐，注意包名必须全小写）

```bash
dsh plugin --profile web add liweneval-dsh
```

> **提示**：npm 与 DeepSeek Harness 包名校验强制要求**全小写**（`liweneval-dsh`）。若输入大写 `LIWENEVAL-dsh` 会报错 `not a package name the registry accepts`。

### 方式二：在 DSH Discover 插件市场搜索安装

1. 在 DeepSeek Harness 中打开 **插件 → 实验性插件**，开启 **自定义插件索引**。
2. 打开 **插件 → 发现 → 添加索引源**，填入：
   ```text
   https://raw.githubusercontent.com/wenhuang2333/LIWENEVAL-dsh/market/index.json
   ```
3. 搜索 **`liweneval-dsh`** 或 **`LIWENEVAL`** 点击安装。

### 方式三：从 GitHub 或本地目录安装

```bash
# 直接从 GitHub 安装（零构建脚本，已预编译 ESM 与 MoonBit 内核）
dsh plugin --profile web add github:wenhuang2333/LIWENEVAL-dsh

# 指定发布标签
dsh plugin --profile web add github:wenhuang2333/LIWENEVAL-dsh#v0.1.2

# 或从本地目录安装
dsh plugin --profile web add /path/to/LIWENEVAL-dsh
```

环境要求：DeepSeek Harness `>=0.2.2-rc.2 <0.3.0`，Node.js `>=20`。

## 相比上游 CLI / Wasm 桥接的核心扩展

1. **有状态实时 RV-LTLf 护栏（`ctx.tools.guard()`）**：在每次工具派发**前**执行非破坏性投机前瞻校验 `probe()`（覆盖先读后改、危险 `bash` 指令、间接提示词注入金丝雀防御、重试死循环与预算限制）。默认以 **`shadow` 模式**挂载（仅记录 `would_block` 证据不中断工作流），可随时通过配置或 `/eval-policy mode enforce` 热切换至 **`enforce`** 硬拦截或 **`off`**。
2. **自动实时轨迹录制器**：无损将 DSH `session/event`（`system/message`、`user/message`、`assistant/message`、`tool/call`、`tool/result`、`turn/end`）映射为内存中有界、默认脱敏的 Canonical Trace IR（LRU 淘汰、零遥测、零自动落盘）。
3. **19 导出扩展 MoonBit ESM 内核**：在原有 6 个 Wasm 导出基础上新增有状态 `monitor_{create,feed,probe,finish,destroy}`、6 格式轨迹导入（`NativeIr`、`OpenAiResponses`、`AnthropicMessages`、`McpJsonRpcLog`、`MariaJsonl`、`OtelGenAi`）、秘密/UUID 规范化脱敏、全部 4 个确定性 Grader + 内置 JSON Schema 校验、全量聚类感知统计套件（`pass@k`、UMVUE `pass^k`、ICC/DEFF、Cluster BCa CI、置换检验、McNemar、BH/Holm、MDE、TOST、Pareto 门禁）、5 种混沌预设 + `apply_fault_to_output` 以及 6 格式严格转义报告渲染器。
4. **DSH 原生策略包**：内置 2 套面向 DSH 真实工具名的策略包（`dsh_workspace_safety_v1`、`dsh_loop_and_budget_v1`）与 4 套 LIWENEVAL 经典策略包（`coding_agent_safety_v1`、`efficiency_and_loop_guard_v1`、`mcp_chaos_resilience_v1`、`prompt_injection_defense_v1`），并支持 `toolAliases` 别名映射。
5. **可选确定性混沌注入钩子**：`liweneval-chaos-hook`（默认**禁用**）仅在显式启用且配置 `targetTools` 白名单时注入可复现的 `LIWENEVAL_CHAOS` 故障。

## Bundle 组件行（`cordis.patch.yml`）

| Row ID | 子路径入口 | 默认状态 | 职责 |
| --- | --- | --- | --- |
| `liweneval-engine` | `liweneval-dsh/service` | 启用 | 注册 `ctx.liweneval`、加载内核与内置策略、管理 LRU 录制器 |
| `liweneval-guard` | `liweneval-dsh/guard` | 启用（`shadow`） | 实时录制 `session/event` + `ctx.tools.guard()` RV-LTLf 前瞻校验 |
| `liweneval-tools` | `liweneval-dsh/tools` | 启用 | 7 个有界模型工具 |
| `liweneval-commands` | `liweneval-dsh/commands` | 启用 | 8 个零模型 token 人类斜杠命令 |
| `liweneval-prompt` | `liweneval-dsh/prompt` | 启用 | KV-cache 恒定静态提示词（`interpolate: false`） |
| `liweneval-skill` | `liweneval-dsh/skill` | 启用 | 可选挂载内置 `liweneval-verify` 技能 |
| `liweneval-chaos-hook` | `liweneval-dsh/chaos-hook` | **禁用** | 仅用于评测 Profile 的确定性故障注入器 |

## 模型工具（7 个）

- `liweneval_check_spec` — 编译并执行静态极性检查（`E101`–`E205`、`W301`–`W305`）。
- `liweneval_verify` — 验证轨迹文件（自动识别 6 格式）或当前会话，返回证明树与 `NearMiss` 归因。
- `liweneval_grade` — 运行 `budget`、`loop_thrashing`、`anti_fabrication` 与 JSON Schema `tool_contracts` Grader。
- `liweneval_diff` — 结构化 Patience 轨迹差分（`ExactArgs` / `ToolNameOnly`），可选脱敏规范化。
- `liweneval_compare` — 全量聚类感知统计回归门禁与 Pareto 决策。
- `liweneval_chaos` — 5 种预设确定性 MCP 混沌模拟 + 顺序无关哈希不变量校验。
- `liweneval_report` — 输出 `markdown`、`json`、`junit`、`sarif`、`html`、`ansi` 报告（支持工作区沙箱 `output_path` 落盘）。

## 斜杠命令（0 模型 Token）

- `/eval-status` · `/eval-verify [policy]` · `/eval-grade` · `/eval-policy [list|show|mode|use|load]`
- `/eval-diff <baseline> [candidate]` · `/eval-compare <input.json>` · `/eval-chaos <preset> [seed]` · `/eval-export [path] [format]`

## 开发与验证

```bash
bash scripts/build-kernel.sh   # 需要 MoonBit 工具链及同级 ../code 目录
pnpm install
pnpm run build                 # 构建 lib/*.js 与 lib/*.d.ts
pnpm run typecheck             # tsc --noEmit（严格模式）
pnpm test                      # 运行 Vitest 全量测试（内核、录制器、护栏、工具、清单、HMR 集成）
```

## 设计文档

- [架构设计与生态定位](docs/01-architecture-and-positioning.md)
- [DSH 插件规范与功能扩展设计](docs/02-dsh-plugin-spec-and-extensions.md)
- [接口契约与工具协议](docs/03-interface-contracts-and-tools.md)
- [测试验收标准与实施路线](docs/04-testing-acceptance-and-roadmap.md)

## 已知限制

- 会话池驻留单进程内存，跨进程对比请通过 `/eval-export` 导出 JSON 后处理。
- 投机前瞻 `probe()` 会基于 `[...history, proposed]` 重放评估（受 `maxEventsPerSession: 2000` 约束，典型会话耗时亚毫秒至数毫秒）。
- `v0.1.0` 不包含 DSH 侧边栏独立 UI 面板；可通过 `/eval-export` 或 `liweneval_report` 生成自包含防 XSS HTML 报告。
- 当前集成测试基于真实 `@deepseek-ai/dsh-*` 服务组件与合成 `session/event` 事件流驱动；建议在开启 `enforcement: enforce` 前先在 `shadow` 模式下观察真实会话。
