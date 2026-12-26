# liweneval-dsh

English | [简体中文](README.zh-CN.md)

**Deterministic AI Agent trajectory verification (`FO-LTLf+P`), live RV-LTLf runtime guardrail, MCP chaos simulator, and cluster-aware statistical regression gate for DeepSeek Harness.**

`liweneval-dsh` embeds the pure MoonBit [LIWENEVAL](https://github.com/wenhuang2333/LIWENEVAL) engine directly inside DeepSeek Harness (`dsh >=0.2.2-rc.2 <0.3.0`) as a prebuilt, zero-dependency ESM kernel (`runtime/liweneval-kernel.mjs`, **19 exported functions**). No external binary, no network access, no postinstall scripts, and no MoonBit toolchain required to install.

## Install

### Option 1: Install from npm (recommended — lowercase package name!)

```bash
dsh plugin --profile web add liweneval-dsh
```

> **Note:** npm and DeepSeek Harness require **lowercase** package names (`liweneval-dsh`, not `LIWENEVAL-dsh`). Typing uppercase `LIWENEVAL-dsh` in the package input triggers `not a package name the registry accepts`.

### Option 2: Search & install from DSH Discover (Plugin Market)

1. In DeepSeek Harness, open **Plugins → Experimental plugins** and enable **Custom plugin indexes**.
2. Open **Plugins → Discover → Add index source** and add:
   ```text
   https://raw.githubusercontent.com/wenhuang2333/LIWENEVAL-dsh/market/index.json
   ```
3. Search for **`liweneval-dsh`** (or **`LIWENEVAL`**) and click **Install**.

### Option 3: Install directly from GitHub or local checkout

```bash
# Latest main (zero build scripts required; prebuilt ESM + MoonBit kernel included)
dsh plugin --profile web add github:wenhuang2333/LIWENEVAL-dsh

# Pin a specific release tag
dsh plugin --profile web add github:wenhuang2333/LIWENEVAL-dsh#v0.1.2

# Or from a local checkout
dsh plugin --profile web add /path/to/LIWENEVAL-dsh
```

Requires DeepSeek Harness `>=0.2.2-rc.2 <0.3.0` and Node.js `>=20`.

## Key Extensions Over Base LIWENEVAL CLI / Wasm

1. **Stateful RV-LTLf Guardrail (`ctx.tools.guard()`)** — Live non-mutating speculative `probe()` checks every proposed tool call *before* dispatch against `FO-LTLf+P` policies (edit-after-read, destructive `bash`, prompt-injection canary defense, retry loops, budget caps). Defaults to **`shadow`** mode (records would-block evidence without interrupting workflows); hot-switch to **`enforce`** or **`off`** anytime via config or `/eval-policy mode enforce`.
2. **Automatic Live Trace Recorder** — Losslessly maps DSH `session/event` (`system/message`, `user/message`, `assistant/message`, `tool/call`, `tool/result`, `turn/end`) into bounded, secret-redacted Canonical Trace IR in memory (LRU-capped, zero telemetry, zero auto disk writes).
3. **19-Export Extended MoonBit ESM Kernel** — Expands the original 6-export Wasm bridge with stateful `monitor_{create,feed,probe,finish,destroy}`, 6-format trace import (`NativeIr`, `OpenAiResponses`, `AnthropicMessages`, `McpJsonRpcLog`, `MariaJsonl`, `OtelGenAi`), secret/UUID canonicalization, all 4 deterministic graders + built-in JSON Schema validator, full cluster statistical suite (`pass@k`, UMVUE `pass^k`, ICC/DEFF, Cluster BCa CI, permutation, McNemar, BH/Holm, MDE, TOST, Pareto gate), 5 chaos presets + `apply_fault_to_output`, and 6-format XSS-escaped report rendering.
4. **DSH-Native Policy Packs** — Ships 2 DSH-native policies (`dsh_workspace_safety_v1`, `dsh_loop_and_budget_v1`) alongside the 4 classic LIWENEVAL packs (`coding_agent_safety_v1`, `efficiency_and_loop_guard_v1`, `mcp_chaos_resilience_v1`, `prompt_injection_defense_v1`), plus configurable `toolAliases`.
5. **Opt-In Deterministic Chaos Hook** — `liweneval-chaos-hook` (disabled by default) injects reproducible `LIWENEVAL_CHAOS` failures on an explicit `targetTools` allowlist for resilience testing.

## Bundle Rows (`cordis.patch.yml`)

| Row ID | Entry | Default | Purpose |
| --- | --- | --- | --- |
| `liweneval-engine` | `liweneval-dsh/service` | enabled | Registers `ctx.liweneval`, loads kernel & built-in policies, owns LRU recorder |
| `liweneval-guard` | `liweneval-dsh/guard` | enabled (`shadow`) | Live `session/event` recording + `ctx.tools.guard()` RV-LTLf probe |
| `liweneval-tools` | `liweneval-dsh/tools` | enabled | 7 bounded model-facing tools |
| `liweneval-commands` | `liweneval-dsh/commands` | enabled | 8 zero-token human slash commands |
| `liweneval-prompt` | `liweneval-dsh/prompt` | enabled | Static KV-cache-stable guidance (`interpolate: false`) |
| `liweneval-skill` | `liweneval-dsh/skill` | enabled | Optional bundled `liweneval-verify` skill |
| `liweneval-chaos-hook` | `liweneval-dsh/chaos-hook` | **disabled** | Opt-in deterministic fault injector for evaluation profiles |

## Model Tools (7)

- `liweneval_check_spec` — Compile & polarity-check `.ltlf` policies (`E101`–`E205`, `W301`–`W305`).
- `liweneval_verify` — Verify a trace file (6 formats auto-detected) or the live session with proof trees & `NearMiss` attribution.
- `liweneval_grade` — Run `budget`, `loop_thrashing`, `anti_fabrication`, and JSON Schema `tool_contracts` graders.
- `liweneval_diff` — Structural Patience Trace Diff (`ExactArgs` / `ToolNameOnly`) with optional redaction.
- `liweneval_compare` — Full cluster-aware statistical regression gate & Pareto decision.
- `liweneval_chaos` — Deterministic MCP chaos simulation across 5 presets + order-invariance hash check.
- `liweneval_report` — Render `verdicts` / `diff` / `compare` in `markdown`, `json`, `junit`, `sarif`, `html`, or `ansi` (optional workspace-sandboxed `output_path`).

## Slash Commands (0 Model Tokens)

- `/eval-status` · `/eval-verify [policy]` · `/eval-grade` · `/eval-policy [list|show|mode|use|load]`
- `/eval-diff <baseline> [candidate]` · `/eval-compare <input.json>` · `/eval-chaos <preset> [seed]` · `/eval-export [path] [format]`

## Development & Verification

```bash
bash scripts/build-kernel.sh   # requires MoonBit toolchain + sibling ../code
pnpm install
pnpm run build                 # emits lib/*.js + lib/*.d.ts
pnpm run typecheck             # tsc --noEmit (strict)
pnpm test                      # Vitest kernel, recorder, guard, tools, manifest, HMR integration
```

## Documentation

- [Architecture & Positioning](docs/01-architecture-and-positioning.md)
- [DSH Plugin Spec & Extensions](docs/02-dsh-plugin-spec-and-extensions.md)
- [Interface Contracts & Tools](docs/03-interface-contracts-and-tools.md)
- [Testing, Acceptance & Roadmap](docs/04-testing-acceptance-and-roadmap.md)

## Known Limitations

- Per-process in-memory session pool (use `/eval-export` to compare traces across processes).
- Speculative `probe()` replays `[...history, proposed]` per call (bounded by `maxEventsPerSession: 2000`; sub-millisecond for typical sessions).
- No DSH sidebar UI panel in `v0.1.0`; export self-contained XSS-escaped HTML reports via `/eval-export` or `liweneval_report`.
- Tests exercise real `@deepseek-ai/dsh-*` services with synthetic `session/event` streams; live model testing in DSH Desktop is recommended before enabling `enforcement: enforce`.
