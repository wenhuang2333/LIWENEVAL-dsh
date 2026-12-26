# LIWENEVAL-dsh — 测试验收标准与实施路线

## 1. 分阶段实施路线

1. **阶段 0（已完成于本阶段）**：完成 4 份设计文档（`docs/01`–`04`），明确架构、扩展能力、接口契约与验收门禁。
2. **阶段 1（MoonBit 内核桥接）**：创建 `plugin/moon.work` 与 `plugin/kernel/`，实现 18+ 导出函数的 ESM FFI 桥接，通过 `scripts/build-kernel.sh` 编译发布 `runtime/liweneval-kernel.mjs`（目标：零警告、零外部依赖）。
3. **阶段 2（核心服务层）**：实现 `types.ts`、`errors.ts`、`config.ts`、`path-guard.ts`、`recorder.ts`（DSH `session/event` -> Canonical Trace IR + 秘密脱敏）、`policies.ts`（6 个内置 `.ltlf` 策略包）、`backends/moonbit-js.ts`、`service.ts`。
4. **阶段 3（运行时消费者）**：实现 `guard.ts`（`tools.guard()` + 投机式前瞻 RV-LTLf）、`chaos-hook.ts`（默认禁用）、`tools/*`（7 个工具）、`commands.ts`（8 个斜杠命令）、`prompt.ts`、`skill.ts`、`index.ts`。
5. **阶段 4（打包、国际化与文档）**：添加 `icon.svg`、`locale/`（8 语言 + 子路径）、`skills/liweneval-verify/SKILL.md`、`cordis.patch.yml`、`README.md`、`README.zh-CN.md`，执行 `tsdown` 构建 `lib/*.js` + `lib/*.d.ts` 与 `tsc --noEmit`。
6. **阶段 5（多层验证与发布）**：运行 Vitest 全量测试套件（含真实 `cordis.patch.yml` 编译产物端到端装卸 + HMR 热重载），验证 `npm pack` 干跑内容纯净，推送至 `git@github.com:wenhuang2333/LIWENEVAL-dsh.git`，并在 `wenhuang2333/LIWENEVAL` 的 `README.md` 与 `README.zh-CN.md` 中添加生态集成说明。

## 2. 测试矩阵与验收门禁

| 测试文件 | 验收覆盖 | 通过门槛 |
| --- | --- | --- |
| `tests/kernel.test.ts` | 全部 18+ 导出函数：版本、Spec 编译（含 `E105`/`E106`/`W305`）、批量验证 + `NearMiss`/`explain_pass`、有状态 Monitor（`feed` / 非破坏性 `probe` / `finish` / `destroy`）、6 格式导入（JSON/JSONL）、脱敏与 UUID 规范化、4 个 Grader + Schema 校验、全量聚类统计（`pass@k`、UMVUE `pass^k`、ICC/DEFF、BCa、McNemar、BH/Holm、TOST、Pareto）、6 格式报告（含 HTML XSS 转义）、5 个混沌预设与 `apply_fault_to_output` | 100% 通过 |
| `tests/service-recorder.test.ts` | `SessionRecorder` 对 `system/message`、`user/message`、`assistant/message`、`tool/call`、`tool/result`、`turn/end` 的转换、seq 单调性、损坏参数 JSON 兜底、秘密脱敏、LRU 会话上限、`path-guard` 词法与符号链接越界拦截 | 100% 通过 |
| `tests/guard.test.ts` | `shadow` 放行并记录 `would_block`、`enforce` 硬拦截危险 `bash` 与未先读后改与金丝雀注入后外发、非破坏性 `probe` 不污染已记录历史、`skipTools` 跳过、`signal.aborted` 取消优先、旧宿主缺失 `tools.guard()` 时的显式失败/降级策略、`chaos-hook` 仅作用于 `targetTools` 且标记 `ChaosInjected` | 100% 通过 |
| `tests/tools-commands.test.ts` | 7 个工具的 schema / 正常执行 / 错误输入（`ToolArgsError` / 越界路径）/ 呈现回调；8 个斜杠命令（含 `/eval-policy mode enforce` 热切换与 `/eval-export` 落盘）；`prompt` 静态常量 `interpolate: false`；`skill` 加载与卸载 | 100% 通过 |
| `tests/bundle-manifest.test.ts` | `package.json` `exports`/`files`/`engines`/`dsh.bundle.patch`、所有 `locale/*.json` 合法性、`cordis.patch.yml` 行结构、6 个内置 `.ltlf` 策略全部通过 `compile_spec` 零 Error、预编译 `runtime/liweneval-kernel.mjs` 与 `lib/*.js` 齐全 | 100% 通过 |
| `tests/dsh-integration.test.ts` | 解析真实 `cordis.patch.yml`，动态导入构建产物 `lib/*.js`，挂载到真实 `@deepseek-ai/cordis` + `SystemPrompt` + `ToolsService` + `CommandRuntime` + `SkillRegistry` 宿主，跑通完整工作流（录制 -> 前瞻拦截 -> 工具调用 -> 斜杠命令 -> 导出 -> 全量 LIFO 卸载 -> 无重复注册热重载） | 100% 通过 |

## 3. 已知限制与后续演进（诚实边界）

- **工具名差异**：内置经典策略使用 `read_file`/`edit_file`/`shell_exec`；内置 DSH 原生策略使用 `read`/`edit`/`write`/`apply_patch`/`bash`。跨生态工具名（如 MCP 自定义前缀工具）需通过 `toolAliases` 或自定义 `.ltlf` 策略显式映射。
- **实时前瞻校验复杂度**：因上游 `OnlineMonitor` 未暴露 `clone()`，`monitor_probe` 每次前瞻会在 `[...history, proposed]` 上重建 `TraceIndex` 并执行 `evaluate_rule`。在默认 `maxEventsPerSession: 2000` 内延迟为亚毫秒至数毫秒级；极端超长会话可通过配置 `probeTimeoutMs` / `skipTools` 或裁剪窗口控制。
- **多进程不共享内存**：每个 DSH 进程维护独立的内存会话池，跨进程对比请通过 `/eval-export` 落盘 JSON 后再执行 `liweneval_diff` / `liweneval_compare`。
- **桌面 GUI 可视化面板**：本版本专注 headless/CLI/Web/Desktop 全 Profile 通用的 Cordis 后端服务、护栏、工具、命令与 HTML 自包含报告导出；独立 DSH 侧边栏 UI Slot 面板留作后续 `v0.2.0` 扩展。
- **真实模型在线端到端验证**：单元与集成测试使用真实 `@deepseek-ai/dsh-*` 服务组件 + 合成 `session/event` 驱动，不消耗真实 API 额度；真实模型会话实测留待用户在 DSH Desktop 中启用验证。
