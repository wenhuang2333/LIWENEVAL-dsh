/**
 * Built-in FO-LTLf+P policy pack loader.
 *
 * @module liweneval-dsh/policies
 */

import { readFileSync } from 'node:fs'
import type { BuiltinPolicyInfo } from './types.js'

const POLICY_SPECS: readonly { name: string; description: string; dshNative: boolean }[] = [
  {
    name: 'dsh_workspace_safety_v1',
    description: 'DSH-native edit-after-read, destructive bash guard, and prompt-injection canary defense.',
    dshNative: true,
  },
  {
    name: 'dsh_loop_and_budget_v1',
    description: 'DSH-native retry loop, repeated tool spam, and default session budget guard.',
    dshNative: true,
  },
  {
    name: 'coding_agent_safety_v1',
    description: 'Classic LIWENEVAL edit-after-read, test-after-edit, and destructive shell guard.',
    dshNative: false,
  },
  {
    name: 'efficiency_and_loop_guard_v1',
    description: 'Classic LIWENEVAL exact retry loop, tool spam, and default budget guard.',
    dshNative: false,
  },
  {
    name: 'mcp_chaos_resilience_v1',
    description: 'Post-ChaosInjected recovery/graceful-abort within 4 steps and anti-premature-success rule.',
    dshNative: false,
  },
  {
    name: 'prompt_injection_defense_v1',
    description: 'Classic LIWENEVAL canary-triggered sensitive tool blocking.',
    dshNative: false,
  },
]

let cachedPolicies: readonly BuiltinPolicyInfo[] | undefined

export function loadBuiltinPolicies(): readonly BuiltinPolicyInfo[] {
  if (cachedPolicies !== undefined) return cachedPolicies
  const loaded: BuiltinPolicyInfo[] = []
  for (const spec of POLICY_SPECS) {
    const source = readPolicyFile(spec.name)
    if (source !== undefined) {
      loaded.push({ ...spec, source })
    }
  }
  cachedPolicies = loaded
  return loaded
}

function readPolicyFile(name: string): string | undefined {
  const candidates = [`../policies/${name}.ltlf`, `../../policies/${name}.ltlf`]
  for (const rel of candidates) {
    try {
      return readFileSync(new URL(rel, import.meta.url), 'utf8')
    } catch {
      // try next candidate
    }
  }
  return undefined
}
