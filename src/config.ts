/**
 * Configuration schemas (`@deepseek-ai/schemastery`) and resolvers.
 *
 * @module liweneval-dsh/config
 */

import Schema from '@deepseek-ai/schemastery'
import type { GuardMode, ReportFormatName } from './types.js'

export interface ServiceConfig {
  maxSessions: number
  maxEventsPerSession: number
  maxFieldChars: number
  redactSecrets: boolean
  defaultFuel: number
  defaultPolicies: string[]
  toolAliases: Record<string, string>
}

export const ServiceConfigSchema: Schema<ServiceConfig> = Schema.object({
  maxSessions: Schema.number().default(32),
  maxEventsPerSession: Schema.number().default(2000),
  maxFieldChars: Schema.number().default(8192),
  redactSecrets: Schema.boolean().default(true),
  defaultFuel: Schema.number().default(500_000),
  defaultPolicies: Schema.array(Schema.string()).default([
    'dsh_workspace_safety_v1',
    'dsh_loop_and_budget_v1',
  ]),
  toolAliases: Schema.dict(Schema.string()).default({}),
})

export function resolveServiceConfig(raw?: Partial<ServiceConfig>): ServiceConfig {
  return {
    maxSessions: clampInt(raw?.maxSessions, 1, 512, 32),
    maxEventsPerSession: clampInt(raw?.maxEventsPerSession, 50, 20_000, 2000),
    maxFieldChars: clampInt(raw?.maxFieldChars, 256, 65_536, 8192),
    redactSecrets: raw?.redactSecrets ?? true,
    defaultFuel: clampInt(raw?.defaultFuel, 10_000, 5_000_000, 500_000),
    defaultPolicies:
      Array.isArray(raw?.defaultPolicies) && raw.defaultPolicies.length > 0
        ? raw.defaultPolicies.filter((s) => typeof s === 'string' && s.trim() !== '')
        : ['dsh_workspace_safety_v1', 'dsh_loop_and_budget_v1'],
    toolAliases:
      raw?.toolAliases && typeof raw.toolAliases === 'object'
        ? Object.fromEntries(
            Object.entries(raw.toolAliases).filter(
              (entry): entry is [string, string] =>
                typeof entry[0] === 'string' && typeof entry[1] === 'string',
            ),
          )
        : {},
  }
}

export interface GuardConfig {
  enabled: boolean
  enforcement: GuardMode
  policies: string[]
  skipTools: string[]
  maxDenialHistory: number
  maxReasonChars: number
}

export const GuardConfigSchema = Schema.object({
  enabled: Schema.boolean().default(true),
  enforcement: Schema.union(['off', 'shadow', 'enforce']).default('shadow'),
  policies: Schema.array(Schema.string()).default([]),
  skipTools: Schema.array(Schema.string()).default([]),
  maxDenialHistory: Schema.number().default(50),
  maxReasonChars: Schema.number().default(1200),
})

export function resolveGuardConfig(raw?: Partial<GuardConfig>): GuardConfig {
  const enforcement: GuardMode =
    raw?.enforcement === 'off' || raw?.enforcement === 'enforce' || raw?.enforcement === 'shadow'
      ? raw.enforcement
      : 'shadow'
  return {
    enabled: raw?.enabled ?? true,
    enforcement,
    policies: Array.isArray(raw?.policies)
      ? raw.policies.filter((s) => typeof s === 'string' && s.trim() !== '')
      : [],
    skipTools: Array.isArray(raw?.skipTools)
      ? raw.skipTools.filter((s) => typeof s === 'string' && s.trim() !== '')
      : [],
    maxDenialHistory: clampInt(raw?.maxDenialHistory, 1, 500, 50),
    maxReasonChars: clampInt(raw?.maxReasonChars, 120, 4096, 1200),
  }
}

export interface ToolsConfig {
  toolTimeoutMs: number
  defaultFuel: number
  maxOutputChars: number
  maxFileBytes: number
}

export const ToolsConfigSchema = Schema.object({
  toolTimeoutMs: Schema.number().default(15_000),
  defaultFuel: Schema.number().default(500_000),
  maxOutputChars: Schema.number().default(16_000),
  maxFileBytes: Schema.number().default(4 * 1024 * 1024),
})

export function resolveToolsConfig(raw?: Partial<ToolsConfig>): ToolsConfig {
  return {
    toolTimeoutMs: clampInt(raw?.toolTimeoutMs, 1000, 120_000, 15_000),
    defaultFuel: clampInt(raw?.defaultFuel, 10_000, 5_000_000, 500_000),
    maxOutputChars: clampInt(raw?.maxOutputChars, 1000, 100_000, 16_000),
    maxFileBytes: clampInt(raw?.maxFileBytes, 4096, 64 * 1024 * 1024, 4 * 1024 * 1024),
  }
}

export interface CommandsConfig {
  defaultExportDir: string
  defaultExportFormat: ReportFormatName
}

export const CommandsConfigSchema = Schema.object({
  defaultExportDir: Schema.string().default('.liweneval'),
  defaultExportFormat: Schema.union(['json', 'markdown', 'html', 'sarif', 'junit', 'ansi']).default('markdown'),
})

export function resolveCommandsConfig(raw?: Partial<CommandsConfig>): CommandsConfig {
  const fmt = raw?.defaultExportFormat
  const defaultExportFormat: ReportFormatName =
    fmt === 'json' || fmt === 'markdown' || fmt === 'html' || fmt === 'sarif' || fmt === 'junit' || fmt === 'ansi'
      ? fmt
      : 'markdown'
  return {
    defaultExportDir:
      typeof raw?.defaultExportDir === 'string' && raw.defaultExportDir.trim() !== ''
        ? raw.defaultExportDir.trim()
        : '.liweneval',
    defaultExportFormat,
  }
}

export interface PromptConfig {
  order: number
}

export const PromptConfigSchema = Schema.object({
  order: Schema.number().default(630),
})

export function resolvePromptConfig(raw?: Partial<PromptConfig>): PromptConfig {
  return { order: clampInt(raw?.order, 100, 2000, 630) }
}

export interface ChaosHookConfig {
  enabled: boolean
  preset: string
  seed: number
  targetTools: string[]
}

export const ChaosHookConfigSchema = Schema.object({
  enabled: Schema.boolean().default(false),
  preset: Schema.string().default('flaky_io'),
  seed: Schema.number().default(42),
  targetTools: Schema.array(Schema.string()).default([]),
})

export function resolveChaosHookConfig(raw?: Partial<ChaosHookConfig>): ChaosHookConfig {
  return {
    enabled: raw?.enabled ?? false,
    preset:
      typeof raw?.preset === 'string' && raw.preset.trim() !== ''
        ? raw.preset.trim()
        : 'flaky_io',
    seed: clampInt(raw?.seed, 0, 2_147_483_647, 42),
    targetTools: Array.isArray(raw?.targetTools)
      ? raw.targetTools.filter((s) => typeof s === 'string' && s.trim() !== '')
      : [],
  }
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  const n = Math.trunc(value)
  if (n < min) return min
  if (n > max) return max
  return n
}
