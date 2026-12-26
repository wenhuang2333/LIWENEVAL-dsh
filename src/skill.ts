/**
 * `liweneval-dsh/skill` — expose the bundled `liweneval-verify` skill when
 * `ctx.skills` is mounted.
 *
 * @module liweneval-dsh/skill
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-skill'

export const name = 'liweneval-skill'
export const inject: string[] = []
export const SKILL_NAME = 'liweneval-verify'

const SKILL_FILE_URL = new URL('../skills/liweneval-verify/SKILL.md', import.meta.url)

const FALLBACK_DESCRIPTION =
  'Author and check FO-LTLf+P safety policies, inspect proof trees and NearMiss witnesses, simulate MCP chaos, and run cluster-aware statistical regression gates.'

const FALLBACK_WHEN_TO_USE =
  'Writing or debugging agent safety policies, investigating a guardrail denial, comparing agent versions statistically, or stress-testing MCP tool resilience.'

const FALLBACK_BODY = [
  '# liweneval-verify',
  '',
  '1. Validate policies with `liweneval_check_spec` before enforcing them.',
  '2. Verify the current session or a trace file with `liweneval_verify` (`explain_pass: true` for passing proof trees).',
  '3. Run `liweneval_grade` for budget, loop-thrashing, anti-fabrication, and JSON Schema contract checks.',
  '4. Use `liweneval_diff`, `liweneval_chaos`, and `liweneval_compare` for regression triage.',
].join('\n')

export function apply(ctx: Context): void {
  ctx.inject(['skills'], (inner) => {
    const skills = inner.get('skills')
    if (!skills) return
    const doc = loadSkillDocument()
    return skills.register({
      name: SKILL_NAME,
      description: doc.description,
      whenToUse: doc.whenToUse,
      content: doc.content,
      source: 'bundled',
      ...(doc.path === undefined ? {} : { path: doc.path }),
      invocation: { modelInvocable: true, userInvocable: true },
    })
  })
}

export function loadSkillDocument(): {
  description: string
  whenToUse: string
  content: string
  path?: string
} {
  try {
    const markdown = readFileSync(SKILL_FILE_URL, 'utf8').replaceAll('\r\n', '\n')
    let description = FALLBACK_DESCRIPTION
    let whenToUse = FALLBACK_WHEN_TO_USE
    let body = markdown
    if (markdown.startsWith('---\n')) {
      const end = markdown.indexOf('\n---', 4)
      if (end !== -1) {
        const fm = markdown.slice(4, end)
        body = markdown.slice(end + 4).replace(/^\n/, '')
        for (const line of fm.split('\n')) {
          const sep = line.indexOf(':')
          if (sep === -1) continue
          const k = line.slice(0, sep).trim()
          const v = line.slice(sep + 1).trim().replace(/^["']|["']$/g, '')
          if (k === 'description' && v !== '') description = v
          if ((k === 'whenToUse' || k === 'when_to_use') && v !== '') whenToUse = v
        }
      }
    }
    return {
      description,
      whenToUse,
      content: body.trim() === '' ? FALLBACK_BODY : body.trim(),
      path: fileURLToPath(SKILL_FILE_URL),
    }
  } catch {
    return { description: FALLBACK_DESCRIPTION, whenToUse: FALLBACK_WHEN_TO_USE, content: FALLBACK_BODY }
  }
}
