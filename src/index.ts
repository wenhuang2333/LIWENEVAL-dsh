/**
 * Root entry of the `liweneval-dsh` bundle.
 *
 * Re-exports types, error taxonomy, config schemas, path guard, kernel loader,
 * and `LiwenEvalService` with zero side effects on import.
 *
 * @module liweneval-dsh
 */

export * from './types.js'
export * from './errors.js'
export * from './config.js'
export {
  canonicalizeWorkspaceRoot,
  tryNormalizeRelativePath,
  validateWorkspaceRelativePath,
} from './path-guard.js'
export { loadBuiltinPolicies } from './policies.js'
export { SessionRecorder } from './recorder.js'
export { loadKernelModule, KERNEL_EXPORTS } from './backends/moonbit-js.js'
export { default as LiwenEvalService } from './service.js'

export const PACKAGE_NAME = 'liweneval-dsh'
export const PACKAGE_VERSION = '0.1.1'
export const SERVICE_KEY = 'liweneval'

export const BUNDLE_ROW_IDS = {
  service: 'liweneval-engine',
  guard: 'liweneval-guard',
  tools: 'liweneval-tools',
  commands: 'liweneval-commands',
  prompt: 'liweneval-prompt',
  skill: 'liweneval-skill',
  chaosHook: 'liweneval-chaos-hook',
} as const
