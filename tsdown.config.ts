import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    service: 'src/service.ts',
    guard: 'src/guard.ts',
    tools: 'src/tools/index.ts',
    commands: 'src/commands.ts',
    prompt: 'src/prompt.ts',
    skill: 'src/skill.ts',
    'chaos-hook': 'src/chaos-hook.ts',
  },
  format: 'esm',
  platform: 'node',
  target: 'node20',
  outDir: 'lib',
  fixedExtension: false,
  dts: true,
  clean: true,
  sourcemap: true,
  deps: {
    neverBundle: [/^@deepseek-ai\//, /runtime\/liweneval-kernel\.mjs$/],
  },
})
