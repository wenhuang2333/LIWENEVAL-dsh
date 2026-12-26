/**
 * Workspace path sandbox blocking lexical traversal and symlink escapes.
 *
 * @module liweneval-dsh/path-guard
 */

import { realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { LiwenEvalError } from './errors.js'

export interface ValidatedWorkspacePath {
  absolutePath: string
  normalizedRelativePath: string
}

const WINDOWS_DRIVE = /^[A-Za-z]:/

export async function canonicalizeWorkspaceRoot(root: string): Promise<string> {
  if (typeof root !== 'string' || root.trim() === '' || root.includes('\0')) {
    throw new LiwenEvalError(
      'A non-empty workspace root is required',
      'LIWENEVAL_WORKSPACE_REQUIRED',
    )
  }
  let canonical: string
  try {
    canonical = await realpath(path.resolve(root))
  } catch (err) {
    throw new LiwenEvalError(
      `Workspace root is not accessible: ${root}`,
      'LIWENEVAL_WORKSPACE_REQUIRED',
      { cause: err },
    )
  }
  const info = await stat(canonical).catch((err: unknown) => {
    throw new LiwenEvalError(
      `Workspace root is not accessible: ${root}`,
      'LIWENEVAL_WORKSPACE_REQUIRED',
      { cause: err },
    )
  })
  if (!info.isDirectory()) {
    throw new LiwenEvalError(
      `Workspace root is not a directory: ${root}`,
      'LIWENEVAL_WORKSPACE_REQUIRED',
    )
  }
  return canonical
}

export async function validateWorkspaceRelativePath(
  workspaceRoot: string,
  relativePath: string,
): Promise<ValidatedWorkspacePath> {
  const canonicalRoot = await canonicalizeWorkspaceRoot(workspaceRoot)
  if (
    typeof relativePath !== 'string' ||
    relativePath.length === 0 ||
    relativePath.includes('\0') ||
    isAbsoluteLike(relativePath)
  ) {
    throwOutside(relativePath, canonicalRoot, 'invalid or absolute path')
  }
  const normalizedRelativePath = tryNormalizeRelativePath(relativePath)
  if (normalizedRelativePath === undefined) {
    throwOutside(relativePath, canonicalRoot, 'traversal or empty path')
  }
  const absolutePath = path.resolve(canonicalRoot, normalizedRelativePath)
  if (!isPathWithin(canonicalRoot, absolutePath)) {
    throwOutside(relativePath, canonicalRoot, 'lexical escape')
  }
  const realTarget = await realpathOrNearest(absolutePath).catch((err: unknown) => {
    throw new LiwenEvalError(
      `Unable to resolve path inside workspace: ${relativePath}`,
      'LIWENEVAL_PATH_OUTSIDE_WORKSPACE',
      { cause: err },
    )
  })
  if (!isPathWithin(canonicalRoot, realTarget)) {
    throwOutside(relativePath, canonicalRoot, 'symlink escape')
  }
  return { absolutePath, normalizedRelativePath }
}

export function tryNormalizeRelativePath(relativePath: unknown): string | undefined {
  if (typeof relativePath !== 'string' || relativePath.length === 0 || relativePath.includes('\0')) {
    return undefined
  }
  if (isAbsoluteLike(relativePath)) return undefined
  const segments = relativePath.replaceAll('\\', '/').split('/')
  const safe: string[] = []
  for (const segment of segments) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') return undefined
    safe.push(segment)
  }
  return safe.length === 0 ? undefined : safe.join('/')
}

function isAbsoluteLike(candidate: string): boolean {
  return (
    path.isAbsolute(candidate) ||
    WINDOWS_DRIVE.test(candidate) ||
    candidate.startsWith('\\\\')
  )
}

function isPathWithin(parent: string, child: string): boolean {
  const relative = path.relative(parent, child)
  if (relative === '') return true
  return (
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  )
}

async function realpathOrNearest(target: string): Promise<string> {
  let current = target
  const missing: string[] = []
  for (;;) {
    try {
      const resolved = await realpath(current)
      return missing.length === 0
        ? resolved
        : path.join(resolved, ...missing.slice().reverse())
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw err
      const parent = path.dirname(current)
      if (parent === current) throw err
      missing.push(path.basename(current))
      current = parent
    }
  }
}

function throwOutside(relativePath: unknown, canonicalRoot: string, reason: string): never {
  throw new LiwenEvalError(
    `Path ${JSON.stringify(relativePath)} is outside workspace ${canonicalRoot} (${reason})`,
    'LIWENEVAL_PATH_OUTSIDE_WORKSPACE',
  )
}
