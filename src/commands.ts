/**
 * `liweneval-dsh/commands` — 8 human-facing slash commands running at 0 model tokens.
 *
 * @module liweneval-dsh/commands
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import {
  CommandDefinitionId,
  type CommandDefinition,
  type CommandInvocation,
  type CommandResult,
} from '@deepseek-ai/dsh-commands'
import type {} from '@deepseek-ai/dsh-working-directory'
import { CommandsConfigSchema, resolveCommandsConfig, type CommandsConfig } from './config.js'
import { describeError } from './errors.js'
import { sessionKeyOf } from './guard.js'
import { validateWorkspaceRelativePath } from './path-guard.js'
import type { GuardMode, ReportFormatName } from './types.js'

export const name = 'liweneval-commands'
export const inject = ['commands', 'liweneval', 'workingDirectory']
export const Config = CommandsConfigSchema

export function apply(ctx: Context, config?: Partial<CommandsConfig>): void {
  const resolved = resolveCommandsConfig(config)
  const active = new Set<Promise<unknown>>()

  const track = <T>(p: Promise<T>): Promise<T> => {
    active.add(p)
    void p.then(
      () => active.delete(p),
      () => active.delete(p),
    )
    return p
  }

  const readFileSafe = async (inv: CommandInvocation, relPath: string): Promise<string> => {
    const root = await ctx.workingDirectory.ensure(inv.agent, inv.signal)
    const validated = await validateWorkspaceRelativePath(root, relPath)
    return readFile(validated.absolutePath, 'utf8')
  }

  const commands: CommandDefinition[] = [
    {
      definitionId: CommandDefinitionId('liweneval-dsh/eval-status'),
      name: 'eval-status',
      description: 'Show LIWENEVAL engine status, recorded trace counters, active policies, and guardrail denials.',
      handler: (inv) =>
        track(
          (async (): Promise<CommandResult> => {
            const key = sessionKeyOf(inv.agent?.session)
            const s = ctx.liweneval.getSessionSummary(key)
            const policies = ctx.liweneval.getSessionPolicies(key)
            const mode = ctx.liweneval.getSessionGuardMode(key, 'shadow')
            const denials = ctx.liweneval.getDenials(key)
            const lines = [
              `LIWENEVAL Engine v${ctx.liweneval.version} (kernel API v${ctx.liweneval.kernelApiVersion})`,
              `Session: ${key}`,
              `Guardrail mode: ${mode}`,
              `Active policies: ${policies.join(', ') || '(none)'}`,
              `Events: ${s?.eventCount ?? 0} | Tool calls: ${s?.toolCallCount ?? 0} | Errors: ${s?.toolErrorCount ?? 0} | Tokens: ${s?.totalTokens ?? 0}`,
              `Denials: shadow=${s?.shadowDenials ?? 0}, enforced=${s?.enforcedDenials ?? 0}`,
            ]
            if (denials.length > 0) {
              lines.push('', 'Recent denials:')
              for (const d of denials.slice(-5)) {
                lines.push(`  - [${d.mode}] ${d.policyName}::${d.ruleName} on ${d.toolName} (seq ${d.seq})`)
              }
            }
            return { kind: 'success', text: lines.join('\n') }
          })(),
        ),
    },
    {
      definitionId: CommandDefinitionId('liweneval-dsh/eval-verify'),
      name: 'eval-verify',
      description: 'Verify the current live session trajectory against an active, built-in, or workspace policy.',
      input: { hint: '[policy_or_rel_path]' },
      handler: (inv) =>
        track(
          (async (): Promise<CommandResult> => {
            try {
              const key = sessionKeyOf(inv.agent?.session)
              const trace = ctx.liweneval.getSessionTrace(key)
              if (trace === undefined || trace.events.length === 0) {
                return { kind: 'error', text: 'Current session has no recorded events yet.' }
              }
              const arg = inv.rawInput.trim()
              const targets =
                arg === ''
                  ? ctx.liweneval.getSessionPolicies(key).map((p) => ctx.liweneval.resolvePolicySource(key, p))
                  : arg.endsWith('.ltlf')
                    ? [{ name: arg, source: await readFileSafe(inv, arg) }]
                    : [ctx.liweneval.resolvePolicySource(key, arg)]
              const sections: string[] = []
              let allOk = true
              for (const t of targets) {
                const res = ctx.liweneval.verifyTrace(t.source, trace)
                if (!res.passed) allOk = false
                sections.push(
                  ctx.liweneval.renderReport({
                    kind: 'verdicts',
                    format: 'markdown',
                    payload: { trace, spec_src: t.source },
                  }),
                )
              }
              return {
                kind: allOk ? 'success' : 'error',
                text: sections.join('\n\n'),
              }
            } catch (err) {
              return { kind: 'error', text: describeError(err) }
            }
          })(),
        ),
    },
    {
      definitionId: CommandDefinitionId('liweneval-dsh/eval-grade'),
      name: 'eval-grade',
      description: 'Run deterministic budget, loop-thrashing, and anti-fabrication graders on the current session.',
      handler: (inv) =>
        track(
          (async (): Promise<CommandResult> => {
            try {
              const key = sessionKeyOf(inv.agent?.session)
              const trace = ctx.liweneval.getSessionTrace(key)
              if (trace === undefined || trace.events.length === 0) {
                return { kind: 'error', text: 'Current session has no recorded events yet.' }
              }
              const res = ctx.liweneval.gradeTrace(trace)
              const lines = [`Graders ${res.passed ? 'PASSED' : 'FAILED'}`]
              for (const g of res.results) {
                lines.push(`  [${g.passed ? 'PASS' : 'FAIL'}] ${g.grader_name} score=${g.score} violations=${g.violations.length}`)
                for (const v of g.violations.slice(0, 5)) {
                  lines.push(`    - step ${v.step} [${v.code}] ${v.message}`)
                }
              }
              return { kind: 'success', text: lines.join('\n') }
            } catch (err) {
              return { kind: 'error', text: describeError(err) }
            }
          })(),
        ),
    },
    {
      definitionId: CommandDefinitionId('liweneval-dsh/eval-policy'),
      name: 'eval-policy',
      description: 'List, inspect, load, or switch session policies and guardrail mode (off|shadow|enforce).',
      input: { hint: 'list | show <name> | mode <off|shadow|enforce> | use <p1,p2> | load <rel_path>' },
      handler: (inv) =>
        track(
          (async (): Promise<CommandResult> => {
            try {
              const key = sessionKeyOf(inv.agent?.session)
              const tokens = splitArgs(inv.rawInput)
              const sub = (tokens[0] ?? 'list').toLowerCase()
              if (sub === 'list') {
                const lines = ['Built-in policies:']
                for (const p of ctx.liweneval.listBuiltinPolicies()) {
                  lines.push(`  - ${p.name}${p.dshNative ? ' (DSH-native)' : ''}: ${p.description}`)
                }
                lines.push('', `Session active: ${ctx.liweneval.getSessionPolicies(key).join(', ') || '(none)'}`)
                lines.push(`Session mode: ${ctx.liweneval.getSessionGuardMode(key, 'shadow')}`)
                return { kind: 'success', text: lines.join('\n') }
              }
              if (sub === 'show' && tokens[1] !== undefined) {
                const resolvedPolicy = ctx.liweneval.resolvePolicySource(key, tokens[1])
                return { kind: 'success', text: resolvedPolicy.source }
              }
              if (sub === 'mode' && tokens[1] !== undefined) {
                const nextMode = tokens[1].toLowerCase()
                if (nextMode !== 'off' && nextMode !== 'shadow' && nextMode !== 'enforce') {
                  return { kind: 'error', text: 'Usage: /eval-policy mode <off|shadow|enforce>' }
                }
                ctx.liweneval.setSessionGuardMode(key, nextMode as GuardMode)
                return { kind: 'success', text: `Guardrail mode set to "${nextMode}" for session ${key}.` }
              }
              if (sub === 'use' && tokens[1] !== undefined) {
                const names = tokens[1].split(',').map((s) => s.trim()).filter(Boolean)
                for (const n of names) ctx.liweneval.resolvePolicySource(key, n)
                ctx.liweneval.setSessionPolicies(key, names)
                return { kind: 'success', text: `Active policies set to: ${names.join(', ')}` }
              }
              if (sub === 'load' && tokens[1] !== undefined) {
                const content = await readFileSafe(inv, tokens[1])
                const check = ctx.liweneval.registerCustomPolicy(key, tokens[1], content)
                if (!check.ok) {
                  return {
                    kind: 'error',
                    text: `Policy compile error:\n${(check.formatted ?? [check.message ?? 'failed']).join('\n')}`,
                  }
                }
                const current = new Set(ctx.liweneval.getSessionPolicies(key))
                current.add(tokens[1])
                ctx.liweneval.setSessionPolicies(key, [...current])
                return {
                  kind: 'success',
                  text: `Loaded and activated ${tokens[1]} (${check.rule_count ?? 0} rules).`,
                }
              }
              return {
                kind: 'error',
                text: 'Usage: /eval-policy list | show <name> | mode <off|shadow|enforce> | use <p1,p2> | load <rel_path>',
              }
            } catch (err) {
              return { kind: 'error', text: describeError(err) }
            }
          })(),
        ),
    },
    {
      definitionId: CommandDefinitionId('liweneval-dsh/eval-diff'),
      name: 'eval-diff',
      description: 'Run Patience structural trace diff between baseline and candidate (or live session).',
      input: { hint: '<baseline_rel_path> [candidate_rel_path]' },
      handler: (inv) =>
        track(
          (async (): Promise<CommandResult> => {
            try {
              const tokens = splitArgs(inv.rawInput)
              if (tokens[0] === undefined) {
                return { kind: 'error', text: 'Usage: /eval-diff <baseline_rel_path> [candidate_rel_path]' }
              }
              const baseRaw = await readFileSafe(inv, tokens[0])
              const baseline = ctx.liweneval.importTrace(baseRaw, 'auto', tokens[0].endsWith('.jsonl'))[0]
              if (baseline === undefined) return { kind: 'error', text: 'Baseline trace is empty.' }
              let candidate = ctx.liweneval.getSessionTrace(sessionKeyOf(inv.agent?.session))
              if (tokens[1] !== undefined) {
                const candRaw = await readFileSafe(inv, tokens[1])
                candidate = ctx.liweneval.importTrace(candRaw, 'auto', tokens[1].endsWith('.jsonl'))[0]
              }
              if (candidate === undefined) {
                return { kind: 'error', text: 'Candidate trace unavailable.' }
              }
              const md = ctx.liweneval.renderReport({
                kind: 'diff',
                format: 'markdown',
                payload: { baseline, candidate },
              })
              return { kind: 'success', text: md }
            } catch (err) {
              return { kind: 'error', text: describeError(err) }
            }
          })(),
        ),
    },
    {
      definitionId: CommandDefinitionId('liweneval-dsh/eval-compare'),
      name: 'eval-compare',
      description: 'Run cluster-aware statistical regression gate from a workspace JSON file.',
      input: { hint: '<input_json_rel_path>' },
      handler: (inv) =>
        track(
          (async (): Promise<CommandResult> => {
            try {
              const tokens = splitArgs(inv.rawInput)
              if (tokens[0] === undefined) {
                return { kind: 'error', text: 'Usage: /eval-compare <input_json_rel_path>' }
              }
              const raw = await readFileSafe(inv, tokens[0])
              const input = JSON.parse(raw) as Record<string, unknown>
              const res = ctx.liweneval.compareStats(input)
              const text = [
                `Gate: ${res.gate_decision} (tasks=${res.task_count})`,
                `Estimate: ${res.ci.estimate.toFixed(4)} CI=[${res.ci.lower.toFixed(4)}, ${res.ci.upper.toFixed(4)}] (${res.ci.method_used})`,
                `p=${res.p_value.toFixed(6)} q=${res.q_value.toFixed(6)} MDE=${res.mde.toFixed(4)} TOST=${String(res.tost_equivalent)}`,
              ].join('\n')
              return { kind: 'success', text }
            } catch (err) {
              return { kind: 'error', text: describeError(err) }
            }
          })(),
        ),
    },
    {
      definitionId: CommandDefinitionId('liweneval-dsh/eval-chaos'),
      name: 'eval-chaos',
      description: 'Run a quick deterministic MCP chaos simulation and verify order invariance.',
      input: { hint: '<preset> [seed]' },
      handler: (inv) =>
        track(
          (async (): Promise<CommandResult> => {
            try {
              const tokens = splitArgs(inv.rawInput)
              const preset = tokens[0] ?? 'flaky_io'
              const seed = tokens[1] !== undefined ? Number.parseInt(tokens[1], 10) : 42
              const calls = [
                { task_id: 't1', method: 'tools/call', tool: 'read_file', args: { path: 'a.mbt' } },
                { task_id: 't1', method: 'tools/call', tool: 'edit_file', args: { path: 'a.mbt' } },
                { task_id: 't2', method: 'tools/call', tool: 'search', args: { q: 'ltlf' } },
              ]
              const sim = ctx.liweneval.simulateChaos({ preset, seed, calls })
              const rev = ctx.liweneval.simulateChaos({ preset, seed, calls: [...calls].reverse() })
              const sig = (l: Record<string, unknown>[]): string =>
                l.map((r) => `${String(r['task_id'])}|${String(r['tool_name'])}|${String(r['hash_hex'])}`).sort().join('\n')
              const invariant = sig(sim.ledger) === sig(rev.ledger)
              return {
                kind: 'success',
                text: `Chaos preset=${sim.policy_id} seed=${seed} steps=${sim.ledger.length} order_invariant=${String(invariant)}`,
              }
            } catch (err) {
              return { kind: 'error', text: describeError(err) }
            }
          })(),
        ),
    },
    {
      definitionId: CommandDefinitionId('liweneval-dsh/eval-export'),
      name: 'eval-export',
      description: 'Export the current redacted session trace or rendered verification report inside the workspace.',
      input: { hint: '[output_rel_path] [json|markdown|html|sarif|junit]' },
      handler: (inv) =>
        track(
          (async (): Promise<CommandResult> => {
            try {
              const key = sessionKeyOf(inv.agent?.session)
              const trace = ctx.liweneval.getSessionTrace(key)
              if (trace === undefined || trace.events.length === 0) {
                return { kind: 'error', text: 'Current session has no recorded events to export.' }
              }
              const tokens = splitArgs(inv.rawInput)
              const format: ReportFormatName = parseExportFormat(tokens[1] ?? resolved.defaultExportFormat)
              const ext = format === 'markdown' ? 'md' : format === 'junit' ? 'junit.xml' : format === 'ansi' ? 'txt' : format
              const targetRel = tokens[0] ?? `${resolved.defaultExportDir}/session-export.${ext}`
              const root = await ctx.workingDirectory.ensure(inv.agent, inv.signal)
              const validated = await validateWorkspaceRelativePath(root, targetRel)
              const cleanTrace = ctx.liweneval.canonicalizeTrace(trace)
              let content: string
              if (format === 'json') {
                content = JSON.stringify(cleanTrace, null, 2)
              } else {
                const pName = ctx.liweneval.getSessionPolicies(key)[0] ?? 'dsh_workspace_safety_v1'
                const specSrc = ctx.liweneval.resolvePolicySource(key, pName).source
                content = ctx.liweneval.renderReport({
                  kind: 'verdicts',
                  format,
                  payload: { trace: cleanTrace, spec_src: specSrc },
                })
              }
              await mkdir(path.dirname(validated.absolutePath), { recursive: true })
              await writeFile(validated.absolutePath, content, 'utf8')
              return {
                kind: 'success',
                text: `Exported ${validated.normalizedRelativePath} (${Buffer.byteLength(content, 'utf8')} bytes, format=${format})`,
              }
            } catch (err) {
              return { kind: 'error', text: describeError(err) }
            }
          })(),
        ),
    },
  ]

  ctx.effect(function* () {
    yield async () => {
      await Promise.allSettled([...active])
    }
    for (const cmd of commands) {
      yield ctx.commands.register(cmd)
    }
  })
}

function splitArgs(raw: string): string[] {
  return raw.trim().split(/\s+/).filter((t) => t !== '')
}

function parseExportFormat(raw: string): ReportFormatName {
  const lower = raw.trim().toLowerCase()
  if (lower === 'json' || lower === 'markdown' || lower === 'html' || lower === 'sarif' || lower === 'junit' || lower === 'ansi') {
    return lower
  }
  return 'markdown'
}
