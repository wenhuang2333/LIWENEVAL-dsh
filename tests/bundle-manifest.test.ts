import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { load as parseYaml } from 'js-yaml'
import { describe, expect, it } from 'vitest'
import { loadKernelModule, unwrapEnvelope } from '../src/backends/moonbit-js.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

describe('bundle manifest, locales, policies, and prebuilt artifacts', () => {
  it('declares valid package.json exports, files, and dsh bundle patch', () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
    expect(pkg.name).toBe('liweneval-dsh')
    expect(pkg.engines?.dsh).toBe('>=0.2.2-rc.2 <0.3.0')
    expect(pkg.dsh?.bundle?.patch).toBe('./cordis.patch.yml')
    expect(existsSync(path.join(ROOT, 'icon.svg'))).toBe(true)
    expect(existsSync(path.join(ROOT, 'runtime/liweneval-kernel.mjs'))).toBe(true)
    expect(existsSync(path.join(ROOT, 'skills/liweneval-verify/SKILL.md'))).toBe(true)
    expect(existsSync(path.join(ROOT, 'README.md'))).toBe(true)
    expect(existsSync(path.join(ROOT, 'README.zh-CN.md'))).toBe(true)

    for (const entry of ['index', 'service', 'guard', 'tools', 'commands', 'prompt', 'skill', 'chaos-hook']) {
      expect(existsSync(path.join(ROOT, 'lib', `${entry}.js`))).toBe(true)
      expect(existsSync(path.join(ROOT, 'lib', `${entry}.d.ts`))).toBe(true)
    }
  })

  it('has valid cordis.patch.yml with 7 independent rows and chaos-hook disabled by default', () => {
    const parsed = parseYaml(readFileSync(path.join(ROOT, 'cordis.patch.yml'), 'utf8')) as {
      insert?: { id: string; name: string; disabled?: boolean }[]
    }[]
    const rows = parsed.flatMap((layer) => layer.insert ?? [])
    expect(rows.map((r) => r.id)).toEqual([
      'liweneval-engine',
      'liweneval-guard',
      'liweneval-tools',
      'liweneval-commands',
      'liweneval-prompt',
      'liweneval-skill',
      'liweneval-chaos-hook',
    ])
    expect(rows.find((r) => r.id === 'liweneval-chaos-hook')?.disabled).toBe(true)
    expect((rows.find((r) => r.id === 'liweneval-guard') as { config?: { enforcement?: string } })?.config?.enforcement).toBe('shadow')
  })

  it('validates all locale JSON files', () => {
    const localeDir = path.join(ROOT, 'locale')
    const walk = (dir: string): string[] => {
      const out: string[] = []
      for (const ent of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name)
        if (ent.isDirectory()) out.push(...walk(full))
        else if (ent.name.endsWith('.json')) out.push(full)
      }
      return out
    }
    const files = walk(localeDir)
    expect(files.length).toBeGreaterThanOrEqual(22)
    for (const file of files) {
      const parsed = JSON.parse(readFileSync(file, 'utf8'))
      expect(typeof parsed?.meta?.title).toBe('string')
      expect(typeof parsed?.meta?.description).toBe('string')
    }
  })

  it('compiles all 6 bundled .ltlf policies with zero errors', async () => {
    const k = await loadKernelModule()
    const files = readdirSync(path.join(ROOT, 'policies')).filter((f) => f.endsWith('.ltlf')).sort()
    expect(files.length).toBe(6)
    for (const f of files) {
      const src = readFileSync(path.join(ROOT, 'policies', f), 'utf8')
      const res = unwrapEnvelope<{ rule_count: number }>(k.liweneval_check_spec(src), `check ${f}`)
      expect(res.rule_count).toBeGreaterThan(0)
    }
  })
})
