# LIWENEVAL-dsh — 架构设计与生态定位

> 文档阶段：开发前设计基线（Design First）。对应包名：`liweneval-dsh`，仓库：`https://github.com/wenhuang2333/LIWENEVAL-dsh`，上游核心：`zhanshishan/liweneval@0.1.1`（纯 MoonBit，零外部依赖）。

## 1. 目标与核心定位

将 `LIWENEVAL` 制作成 DeepSeek Harness（`dsh`，基于 `@deepseek-ai/cordis ~4.1.0` 与 `@deepseek-ai/dsh-* >=0.2.2-rc.2 <0.3.0`）的**原生一等插件包**（Bundle），并在此过程中**扩展**上游 CLI / 6 导出 Wasm 桥接所不具备的实时运行时能力。

它同时覆盖两个场景：

1. **实时运行时护栏（Live RV-LTLf Guardrail）**：在 Agent 会话执行期间实时将 `session/event` 无损录制成脱敏的规范化轨迹（Canonical Trace IR），并通过 DSH `>=0.2.2` 的单调不可绕过关卡 `ctx.tools.guard()` 执行**投机式前瞻校验（Speculative Pre-Dispatch Probe）**——在破坏性或违规工具真正派发前拦截，附带递归证明树（Proof Tree）见证。默认以 `shadow` 模式挂载（仅记录，不意外中断现有工作流），可热切换至 `enforce` 或 `off`。
2. **零成本离线/工作区评测引擎（In-Process Eval & Stats Studio）**：将完整的 `FO-LTLf+P` 编译器与求值器、6 格式轨迹导入器、4 个确定性 Grader（含内置 JSON Schema 校验）、Patience 轨迹差分、5 种 MCP 混沌预设状态机、聚类感知统计回归门禁（`pass@k`、UMVUE `pass^k`、ICC/DEFF、Cluster BCa Bootstrap、置换检验、McNemar、BH/Holm、MDE、TOST、Pareto 门禁）以及 6 格式报告渲染器（ANSI/Markdown/JSON/JUnit/SARIF/HTML）以预编译纯 ESM MoonBit 内核（`runtime/liweneval-kernel.mjs`）内置随包分发——**零外部二进制、零网络依赖、零构建脚本安装**。

## 2. 与既有生态的差异定位

| 组件 | 定位 | 与 `LIWENEVAL-dsh` 的互补关系 |
| --- | --- | --- |
| `liwenjson-dsh` | 在 `tools.guard()` 拦截**单次工具调用的 JSON 参数语法与 Schema 合法性**及模型空转 | 专注**单步参数结构**；`LIWENEVAL-dsh` 专注**跨步时序因果不变量**（如先读后改、注入金丝雀后禁止外发、预算与重试回路）以及离线批量评测统计 |
| `liwenscip-dsh` | 为模型提供 SCIP 语义图与 IDF-PPR RepoMap 代码导航 | 同属 LIWEN `*-dsh` 插件家族，复用相同的 Cordis 多子路径 Bundle、预编译 MoonBit ESM 内核、`path-guard` 沙箱、KV-cache 稳定提示词、多语言 `locale` 与 HMR 安全释放规范 |
| `LIWENEVAL` CLI / Playground | 独立命令行批处理、CI 门禁、浏览器 4 标签页诊断工作台 | 面向离线与 CI；`LIWENEVAL-dsh` 把同一内核**原位嵌入** live Agent 会话，自动录制轨迹并实时阻断违规调用 |

## 3. 系统架构与分层

```mermaid
flowchart TB
  subgraph DSH["DeepSeek Harness Host (Cordis ~4.1.0, dsh >=0.2.2-rc.2 <0.3.0)"]
    EV["session/event"]
    TG["tools.guard()"]
    TR["tools/result"]
    TREG["ctx.tools"]
    CREG["ctx.commands"]
    SP["ctx.systemPrompt"]
    SK["ctx.skills (optional)"]
    WD["ctx.workingDirectory"]
  end

  subgraph Plugin["liweneval-dsh Bundle (cordis.patch.yml — 7 independent rows)"]
    SVC["liweneval-engine\n(service: ctx.liweneval)"]
    GRD["liweneval-guard\n(guard + live recorder)"]
    TLS["liweneval-tools\n(7 model-facing tools)"]
    CMD["liweneval-commands\n(8 zero-token slash cmds)"]
    PRM["liweneval-prompt\n(static KV-cache guidance)"]
    SKL["liweneval-skill\n(liweneval-verify SKILL.md)"]
    CHK["liweneval-chaos-hook\n(opt-in, disabled: true)"]
  end

  subgraph Runtime["In-Process Zero-Dep MoonBit Kernel"]
    K["runtime/liweneval-kernel.mjs\n(compiled from plugin/kernel via moon build --target js --release)"]
    CORE["zhanshishan/liweneval@0.1.1\ntrace · expr · ltlf · graders · stats · chaos · report"]
  end

  subgraph Policies["Built-in Policy Packs (policies/*.ltlf)"]
    P1["dsh_workspace_safety_v1"]
    P2["dsh_loop_and_budget_v1"]
    P3["coding_agent_safety_v1"]
    P4["efficiency_and_loop_guard_v1"]
    P5["mcp_chaos_resilience_v1"]
    P6["prompt_injection_defense_v1"]
  end

  EV --> GRD
  TG --> GRD
  TR --> GRD
  GRD --> SVC
  TLS --> SVC
  CMD --> SVC
  CHK --> SVC
  TREG --- TLS
  CREG --- CMD
  SP --- PRM
  SK --- SKL
  WD --- TLS
  WD --- CMD
  SVC --> K
  K --> CORE
  SVC --- Policies
```

## 4. 核心设计决策（ADR）

- **ADR-1（薄桥接内核，零污染上游）**：在 `plugin/kernel/` 下建立独立 MoonBit 桥接模块 `zhanshishan/liweneval_dsh_kernel`，通过 `plugin/moon.work` 指向 `../code`（只读依赖 `zhanshishan/liweneval@0.1.1`），把原本仅有 6 个导出的 Wasm 桥接扩展为 **18 个纯 ESM FFI 导出**。上游 `LIWENEVAL/code` 的零依赖纯核心与四后端构建完全不受影响。
- **ADR-2（预编译随包分发）**：`runtime/liweneval-kernel.mjs` 与 `lib/*.js` + `lib/*.d.ts` 一并提交至 `LIWENEVAL-dsh` 仓库。用户执行 `dsh plugin --profile web add github:wenhuang2333/LIWENEVAL-dsh` 时无需安装 MoonBit 工具链、无需执行 postinstall 脚本。
- **ADR-3（默认 `shadow` 防护）**：`liweneval-guard` 默认 `enforcement: shadow`（记录违例警告与 `would_block` 计数但不拒绝工具执行），避免新装插件因规则口径差异误杀正常会话；用户可随时通过配置或 `/eval-policy mode enforce` 切换至硬拦截。
- **ADR-4（混沌注入默认关闭）**：`liweneval-chaos-hook` 在 `cordis.patch.yml` 中默认 `disabled: true`，仅在评测/混沌测试 Profile 显式开启，且仅对命中规则的 `tools` 生效，防止误伤生产开发会话。
- **ADR-5（无损脱敏与有界内存）**：会话轨迹池采用 LRU 上限（默认 `maxSessions: 32`）与单会话事件上限（默认 `maxEventsPerSession: 2000`）；所有导出、报告与日志默认开启秘密脱敏（`sk-`、`ghp_`、`AKIA`、`Bearer `），杜绝凭证泄露。
- **ADR-6（工作区路径沙箱）**：任何从模型工具或斜杠命令传入的文件读写路径均经过 `path-guard.ts` 双重校验（词法 `..` / 绝对路径 / 空字节检查 + `realpath` 符号链接越界检查），确保不逃逸出当前会话工作区。
- **ADR-7（KV-Cache 绝对稳定）**：`liweneval-prompt` 以 `interpolate: false` 注册固定常量文本（约 120 tokens），绝不嵌入时间戳、计数、会话 ID 或路径。
- **ADR-8（严格 HMR 安全）**：所有 `ctx.tools.guard()`、工具、命令、提示词、技能、监听器和内核监控句柄均挂在独立 `ctx.effect()` 生命周期内，支持 LIFO 卸载与无报错热重载。

## 5. 安全边界与隐私承诺

- **零网络请求**：内核与插件均不发起任何出站 HTTP/WebSocket 请求。
- **零遥测、零自动落盘**：会话轨迹仅驻留进程内存（有界 LRU），仅在用户显式调用 `/eval-export` 或 `liweneval_report` 指定 `output_path` 时写入工作区内的安全路径。
- **HTML / XML 严格转义**：所有报告渲染委托给上游 `zhanshishan/liweneval/report`，继承严格的 XML 转义与 `<script type="application/json">` 中 `<`/`>` 转义（`\u003c`/`\u003e`），防止 Trace 载荷触发 XSS。
- **ReDoS 防护**：所有规则中的正则均由上游线性时间 O(n·m) Thompson NFA 执行，不接触 JS 回溯式 `RegExp`。
