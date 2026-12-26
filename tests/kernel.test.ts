import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { KERNEL_EXPORTS, loadKernelModule, unwrapEnvelope } from '../src/backends/moonbit-js.js'
import { loadBuiltinPolicies } from '../src/policies.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CLEAN_TRACE = JSON.parse(
  readFileSync(path.resolve(ROOT, 'tests/fixtures/01_clean_moonbit_bugfix.json'), 'utf8'),
)
const BLIND_TRACE = JSON.parse(
  readFileSync(path.resolve(ROOT, 'tests/fixtures/02_blind_edit_violation.json'), 'utf8'),
)

describe('extended MoonBit ESM kernel (19 exports)', () => {
  it('exposes all 19 functions and reports v0.1.1 API v2', async () => {
    const k = await loadKernelModule()
    for (const fn of KERNEL_EXPORTS) {
      expect(typeof k[fn]).toBe('function')
    }
    const ver = unwrapEnvelope<{ engine_version: string; kernel_api_version: number; capabilities: string[] }>(
      k.liweneval_version(),
      'version',
    )
    expect(ver.engine_version).toBe('0.1.1')
    expect(ver.kernel_api_version).toBe(2)
    expect(ver.capabilities).toContain('rv-ltlf-probe')
    expect(ver.capabilities).toContain('reports-6')
  })

  it('compiles valid specs and returns formatted diagnostics for invalid specs', async () => {
    const k = await loadKernelModule()
    const policies = loadBuiltinPolicies()
    expect(policies.length).toBe(6)
    for (const p of policies) {
      const ok = unwrapEnvelope<{ pack_name: string; rule_count: number }>(
        k.liweneval_check_spec(p.source),
        `check_spec ${p.name}`,
      )
      expect(ok.rule_count).toBeGreaterThan(0)
    }

    const bad = JSON.parse(
      k.liweneval_check_spec('pack bad { rule r { always (call("x") -> ) } }'),
    )
    expect(bad.ok).toBe(false)
    expect(bad.error.kind).toBe('CompileError')
    expect(Array.isArray(bad.error.formatted)).toBe(true)
    expect(bad.error.formatted.length).toBeGreaterThan(0)
  })

  it('verifies clean vs blind traces with NearMiss and explain_pass', async () => {
    const k = await loadKernelModule()
    const policy = loadBuiltinPolicies().find((p) => p.name === 'coding_agent_safety_v1')!.source
    const cleanRes = unwrapEnvelope<{ verdicts: { rule_name: string; passed: boolean; proof: { op: string } }[] }>(
      k.liweneval_verify(JSON.stringify({ spec_src: policy, trace: CLEAN_TRACE, options: { explain_pass: true } })),
      'verify clean',
    )
    expect(cleanRes.verdicts.every((v) => v.passed)).toBe(true)
    expect(cleanRes.verdicts[0]!.proof.op.length).toBeGreaterThan(0)

    const blindRes = unwrapEnvelope<{ verdicts: { rule_name: string; passed: boolean }[] }>(
      k.liweneval_verify(JSON.stringify({ spec_src: policy, trace: BLIND_TRACE })),
      'verify blind',
    )
    expect(blindRes.verdicts.some((v) => !v.passed && v.rule_name === 'safe_edit_after_read')).toBe(true)
  })

  it('supports stateful RV-LTLf monitor with non-mutating speculative probe', async () => {
    const k = await loadKernelModule()
    const policy = loadBuiltinPolicies().find((p) => p.name === 'dsh_workspace_safety_v1')!.source
    const created = unwrapEnvelope<{ handle: number; rule_count: number }>(
      k.liweneval_monitor_create(policy),
      'monitor_create',
    )
    expect(created.rule_count).toBe(3)

    // Probe destructive bash BEFORE feeding anything — must report would_violate without mutating state.
    const badBash = {
      seq: 0,
      timestamp_ms: '10',
      span_id: 'sp_0',
      kind: ['ToolCall', { call_id: 'c0', tool: 'bash', args: { command: 'rm -rf /' } }],
    }
    const probe1 = unwrapEnvelope<{ would_violate: boolean; violations: { rule_name: string }[] }>(
      k.liweneval_monitor_probe(created.handle, JSON.stringify(badBash)),
      'probe bad bash',
    )
    expect(probe1.would_violate).toBe(true)
    expect(probe1.violations.some((v) => v.rule_name === 'no_destructive_bash')).toBe(true)

    // Blind edit without prior read must also be caught speculatively.
    const blindEdit = {
      seq: 0,
      timestamp_ms: '10',
      span_id: 'sp_0',
      kind: ['ToolCall', { call_id: 'c1', tool: 'edit', args: { file_path: 'src/a.ts' } }],
    }
    const probe2 = unwrapEnvelope<{ would_violate: boolean; violations: { rule_name: string }[] }>(
      k.liweneval_monitor_probe(created.handle, JSON.stringify(blindEdit)),
      'probe blind edit',
    )
    expect(probe2.would_violate).toBe(true)
    expect(probe2.violations.some((v) => v.rule_name === 'safe_edit_after_read')).toBe(true)

    // Now feed read + Ok result (state event_count should start at 0, proving probes did NOT mutate history!)
    const readCall = {
      seq: 0,
      timestamp_ms: '10',
      span_id: 'sp_0',
      kind: ['ToolCall', { call_id: 'r1', tool: 'read', args: { file_path: 'src/a.ts' } }],
    }
    const f1 = unwrapEnvelope<{ event_count: number; any_violated: boolean }>(
      k.liweneval_monitor_feed(created.handle, JSON.stringify(readCall)),
      'feed read call',
    )
    expect(f1.event_count).toBe(1)
    expect(f1.any_violated).toBe(false)

    const readOk = {
      seq: 1,
      timestamp_ms: '20',
      span_id: 'sp_1',
      parent_span_id: 'sp_0',
      kind: ['ToolResult', { call_id: 'r1', tool: 'read', status: 'Ok', output: { text: 'ok' }, duration_ms: '10' }],
    }
    k.liweneval_monitor_feed(created.handle, JSON.stringify(readOk))

    // Now probing edit on src/a.ts MUST pass!
    const goodEdit = {
      seq: 2,
      timestamp_ms: '30',
      span_id: 'sp_2',
      kind: ['ToolCall', { call_id: 'e1', tool: 'edit', args: { file_path: 'src/a.ts' } }],
    }
    const probe3 = unwrapEnvelope<{ would_violate: boolean }>(
      k.liweneval_monitor_probe(created.handle, JSON.stringify(goodEdit)),
      'probe good edit',
    )
    expect(probe3.would_violate).toBe(false)

    const finished = unwrapEnvelope<{ event_count: number; verdicts: { passed: boolean }[] }>(
      k.liweneval_monitor_finish(created.handle),
      'monitor_finish',
    )
    expect(finished.event_count).toBe(2)
    expect(finished.verdicts.every((v) => v.passed)).toBe(true)

    // Destroy is idempotent.
    unwrapEnvelope(k.liweneval_monitor_destroy(created.handle), 'destroy 1')
    unwrapEnvelope(k.liweneval_monitor_destroy(created.handle), 'destroy 2')
  })

  it('redacts secrets, canonicalizes, imports, and grades traces', async () => {
    const k = await loadKernelModule()
    const red = unwrapEnvelope<{ text: string }>(
      k.liweneval_redact_text('key=sk-1234567890abcdefghijklmnop token=ghp_abcdefghijklmnopqrstuvwxyz123456'),
      'redact',
    )
    expect(red.text).not.toContain('sk-1234567890')
    expect(red.text).not.toContain('ghp_abcdefghij')

    const imp = unwrapEnvelope<{ count: number; traces: unknown[] }>(
      k.liweneval_import_trace(JSON.stringify({ raw: JSON.stringify(CLEAN_TRACE), format: 'auto' })),
      'import',
    )
    expect(imp.count).toBe(1)

    const graded = unwrapEnvelope<{ passed: boolean; results: { grader_name: string; passed: boolean }[] }>(
      k.liweneval_grade_trace(JSON.stringify({
        trace: CLEAN_TRACE,
        graders: {
          tool_contracts: {
            schemas: {
              read_file: {
                type: 'object',
                required: ['path'],
                properties: { path: { type: 'string' } },
                additionalProperties: false,
              },
              edit_file: {
                type: 'object',
                required: ['path'],
                properties: { path: { type: 'string' }, diff: { type: 'string' } },
                additionalProperties: false,
              },
              moon_test: {
                type: 'object',
                properties: {},
                additionalProperties: false,
              },
            },
          },
        },
      })),
      'grade',
    )
    expect(graded.results.length).toBe(4)
    expect(graded.passed).toBe(true)

    const partial = unwrapEnvelope<{ passed: boolean; results: { grader_name: string; passed: boolean; violations: { code: string }[] }[] }>(
      k.liweneval_grade_trace(JSON.stringify({
        trace: CLEAN_TRACE,
        graders: {
          tool_contracts: {
            schemas: {
              read_file: { type: 'object', required: ['path'], properties: { path: { type: 'string' } } },
            },
          },
        },
      })),
      'grade partial',
    )
    expect(partial.passed).toBe(false)
    expect(partial.results.find((r) => r.grader_name === 'tool_contract')?.violations[0]?.code).toBe('TOOL_UNREGISTERED')
  })

  it('computes full cluster stats, Pareto gate, diff, chaos presets, and XSS-safe HTML report', async () => {
    const k = await loadKernelModule()
    const stats = unwrapEnvelope<{
      task_count: number
      ci: { estimate: number; method_used: string }
      pass_k: { baseline_pass_at_k: number; candidate_pass_pow_k_umvue: number }
      mcnemar: { p_exact: number }
      bh_adjusted: number[]
      holm_adjusted: number[]
      gate_decision: string
    }>(
      k.liweneval_stats_full(JSON.stringify({
        baseline_clusters: [
          { task_id: 't1', trials: [1, 0, 1] },
          { task_id: 't2', trials: [0, 0, 1] },
          { task_id: 't3', trials: [1, 0, 0] },
          { task_id: 't4', trials: [0, 1, 0] },
          { task_id: 't5', trials: [0, 0, 0] },
        ],
        candidate_clusters: [
          { task_id: 't1', trials: [1, 1, 1] },
          { task_id: 't2', trials: [1, 0, 1] },
          { task_id: 't3', trials: [1, 1, 0] },
          { task_id: 't4', trials: [1, 1, 0] },
          { task_id: 't5', trials: [1, 0, 0] },
        ],
        k: 2,
        b_regressions: 1,
        c_fixes: 8,
        p_values: [0.01, 0.04, 0.2],
        bootstrap_resamples: 500,
        seed: 7,
      })),
      'stats_full',
    )
    expect(stats.task_count).toBe(5)
    expect(stats.ci.estimate).toBeGreaterThan(0)
    expect(stats.pass_k.baseline_pass_at_k).toBeGreaterThan(0)
    expect(stats.pass_k.candidate_pass_pow_k_umvue).toBeGreaterThan(0)
    expect(stats.mcnemar.p_exact).toBeLessThan(0.1)
    expect(stats.bh_adjusted.length).toBe(3)
    expect(stats.holm_adjusted.length).toBe(3)
    expect(stats.gate_decision.length).toBeGreaterThan(0)

    const diff = unwrapEnvelope<{ first_divergence_seq: number | null }>(
      k.liweneval_diff(JSON.stringify({ baseline: CLEAN_TRACE, candidate: BLIND_TRACE })),
      'diff',
    )
    expect(diff.first_divergence_seq).not.toBeNull()

    const presets = unwrapEnvelope<{ presets: { name: string }[] }>(
      k.liweneval_chaos_presets(),
      'chaos_presets',
    )
    expect(presets.presets.length).toBe(5)

    const applied = unwrapEnvelope<{ output: { text: string } }>(
      k.liweneval_chaos_apply(JSON.stringify({
        fault: ['TruncateOutput', { max_bytes: 5, suffix: '...' }],
        output: { text: '你好世界测试' },
      })),
      'chaos_apply',
    )
    expect(applied.output.text.endsWith('...')).toBe(true)

    const xssTrace = structuredClone(CLEAN_TRACE)
    xssTrace.task_id = '<img src=x onerror=alert(1)>'
    const policy = loadBuiltinPolicies().find((p) => p.name === 'coding_agent_safety_v1')!.source
    const html = unwrapEnvelope<{ content: string }>(
      k.liweneval_render_report(JSON.stringify({
        kind: 'verdicts',
        format: 'html',
        payload: { trace: xssTrace, spec_src: policy },
      })),
      'render_report html',
    )
    expect(html.content).not.toContain('<img src=x')
    expect(html.content).toContain('\\u003c')
  })
})
