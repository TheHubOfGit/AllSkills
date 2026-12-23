import * as path from 'path'
import * as fs from 'fs-extra'
import { createSymlink, isSymlink, pathExists } from './platform'

export function validateName(value: unknown, label = 'Skill name'): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim() ||
    value.length > 200 || /[<>:"/\\|?*\x00-\x1f]/.test(value) ||
    value.startsWith('.') || /[. ]$/.test(value) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value) ||
    ['__proto__', 'constructor', 'prototype', 'manifest.json', 'manifest.json.bak'].includes(value)) {
    throw new Error(`${label} must be a plain file name without path separators, reserved names, or leading dots.`)
  }
}

export function managedPath(hub: string, relative: string): string {
  const name = relative.replace(/\/$/, '')
  validateName(name, 'Manifest path')
  return path.join(hub, name)
}

export function linkPointsTo(link: string, target: string, targetRealPath?: string): boolean {
  let linkTarget: string
  try {
    linkTarget = fs.readlinkSync(link)
  } catch {
    return false
  }
  const resolvedTarget = path.resolve(target)
  const rawTarget = path.resolve(path.dirname(link), linkTarget)
  if (rawTarget === resolvedTarget) return true
  try {
    return fs.realpathSync(link) === (targetRealPath ?? fs.realpathSync(resolvedTarget))
  } catch {
    return false
  }
}

/** A synchronous journal: if any filesystem step or manifest commit fails,
 * restore preceding steps in reverse order. Never overwrite an unrelated file. */
export class FileTransaction {
  private undo: Array<() => void> = []

  move(source: string, destination: string): void {
    if (pathExists(destination)) throw new Error(`'${destination}' already exists. Nothing was replaced.`)
    fs.moveSync(source, destination, { overwrite: false })
    this.undo.push(() => fs.moveSync(destination, source, { overwrite: false }))
  }

  removeLink(link: string, target: string): void {
    if (!pathExists(link)) return
    if (!linkPointsTo(link, target)) {
      throw new Error(`'${link}' is no longer this skill's managed link. Move it aside before retrying.`)
    }
    const originalTarget = fs.readlinkSync(link)
    fs.unlinkSync(link)
    this.undo.push(() => fs.symlinkSync(originalTarget, link, process.platform === 'win32' ? 'junction' : undefined))
  }

  link(target: string, link: string, repair = false): void {
    if (linkPointsTo(link, target)) return
    if (pathExists(link)) {
      if (!repair || !isSymlink(link)) throw new Error(`'${link}' already exists. Nothing was replaced.`)
      const previousTarget = fs.readlinkSync(link)
      fs.unlinkSync(link)
      this.undo.push(() => fs.symlinkSync(previousTarget, link, process.platform === 'win32' ? 'junction' : undefined))
    }
    fs.ensureDirSync(path.dirname(link))
    createSymlink(target, link)
    this.undo.push(() => fs.unlinkSync(link))
  }

  /** Register cleanup for work done outside the journal's own helpers. */
  onRollback(undo: () => void): void { this.undo.push(undo) }

  rollback(): string[] {
    const failures: string[] = []
    for (let i = this.undo.length - 1; i >= 0; i -= 1) {
      try { this.undo[i]() } catch (rollbackError) { failures.push(String(rollbackError)) }
    }
    this.undo.length = 0
    return failures
  }

  run<T>(work: () => T): T {
    try { return work() } catch (error) {
      const failures = this.rollback()
      if (failures.length) throw new Error(`${String(error)}. Some changes could not be restored: ${failures.join('; ')}`)
      throw error
    }
  }
}

/** Resolve symlinked ancestors even when the final destination does not exist. */
export function canonicalPath(value: string, cache?: Map<string, string>): string {
  const resolved = path.resolve(value)
  if (cache) {
    const cached = cache.get(resolved)
    if (cached !== undefined) return cached
  }
  let existing = resolved
  const suffix: string[] = []
  while (!fs.existsSync(existing)) {
    const parent = path.dirname(existing)
    if (parent === existing) break
    suffix.unshift(path.basename(existing))
    existing = parent
  }
  const result = path.join(fs.realpathSync(existing), ...suffix)
  if (cache) cache.set(resolved, result)
  return result
}

/** Resolve directory aliases without resolving the skill symlink itself. */
export function linkLocation(value: string, cache?: Map<string, string>): string {
  return path.join(canonicalPath(path.dirname(value), cache), path.basename(value))
}

export function uniqueLinkPaths(paths: string[], cache?: Map<string, string>): string[] {
  if (paths.length <= 1) return paths
  const seen = new Set<string>()
  return paths.filter((candidate) => {
    const location = linkLocation(candidate, cache)
    if (seen.has(location)) return false
    seen.add(location)
    return true
  })
}
