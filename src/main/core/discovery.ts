import * as path from 'path'
import * as fs from 'fs-extra'
import { getAppDiscoveryRoots, getAppIds, type SkillDiscoveryRoot } from './config'
import { canonicalPath } from './safety'

export interface DiscoveredSkill {
  name: string
  path: string
  source: SkillDiscoveryRoot['source']
}

const MARKERS = new Set(['SKILL.md', 'Skill.md', 'skill.md'])
const IGNORED = new Set(['node_modules', '__pycache__', 'vendor'])

function compareNames(a: fs.Dirent, b: fs.Dirent): number {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
}

/** Read installed packages without moving or registering their source files. */
export function discoverReadOnlySkills(app: string): DiscoveredSkill[] {
  const skills: DiscoveredSkill[] = []
  const seen = new Set<string>()
  for (const root of getAppDiscoveryRoots(app)) {
    const visit = (directory: string, knownRealPath?: string): void => {
      let location: string
      let entries: fs.Dirent[]
      try {
        if (knownRealPath !== undefined) {
          location = knownRealPath
        } else {
          if (!fs.statSync(directory).isDirectory()) return
          location = fs.realpathSync(directory)
        }
        if (seen.has(location)) return
        seen.add(location)
        entries = fs.readdirSync(directory, { withFileTypes: true })
      } catch {
        return
      }

      let hasMarker = false
      let hasPluginJson = false
      let hasSkillsDir = false
      for (const entry of entries) {
        if (MARKERS.has(entry.name)) hasMarker = true
        else if (entry.name === 'plugin.json') hasPluginJson = true
        else if (entry.name === 'skills') hasSkillsDir = true
      }

      if (hasMarker) {
        skills.push({ name: path.basename(directory), path: directory, source: root.source })
        // Some plugins contain a root skill and additional skills in their bundle.
        if (root.source === 'plugin' && hasPluginJson && hasSkillsDir) {
          visit(path.join(directory, 'skills'))
        }
        return // Resources and nested examples belong to this skill, not new skills.
      }

      entries.sort(compareNames)
      for (const entry of entries) {
        const name = entry.name
        if (name.startsWith('.') || IGNORED.has(name)) continue
        const candidate = path.join(directory, name)
        if (root.source === 'cli' && /\.md$/i.test(name)) {
          try {
            if (entry.isFile() || (entry.isSymbolicLink() && fs.statSync(candidate).isFile())) {
              skills.push({ name: path.basename(name, path.extname(name)), path: candidate, source: root.source })
            }
          } catch { /* A package may be updated while discovery is running. */ }
        } else if (entry.isDirectory()) {
          visit(candidate, path.join(location, name))
        } else if (entry.isSymbolicLink()) {
          visit(candidate)
        }
      }
    }
    visit(root.path)
  }
  return skills
}

function isWithin(item: string, directory: string): boolean {
  return item === directory || item.startsWith(directory + path.sep)
}

/** Precompute read-only roots and linked plugin paths once for batch checks. */
export function createReadOnlyPathChecker(cache: Map<string, string> = new Map()): (candidate: string) => boolean {
  const resolvedRoots: string[] = []
  const canonicalRoots: string[] = []
  const discoveredCanonical: string[] = []
  for (const app of getAppIds()) {
    for (const root of getAppDiscoveryRoots(app)) {
      resolvedRoots.push(path.resolve(root.path))
      canonicalRoots.push(canonicalPath(root.path, cache))
    }
    for (const skill of discoverReadOnlySkills(app)) {
      discoveredCanonical.push(canonicalPath(skill.path, cache))
    }
  }
  return (candidate: string): boolean => {
    const requested = path.resolve(candidate)
    for (const root of resolvedRoots) {
      if (isWithin(requested, root)) return true
    }
    const source = canonicalPath(candidate, cache)
    for (const root of canonicalRoots) {
      if (isWithin(source, root)) return true
    }
    // A linked plugin may live in a package cache outside its registration root.
    for (const skillPath of discoveredCanonical) {
      if (isWithin(source, skillPath)) return true
    }
    return false
  }
}

export function isReadOnlySkillPath(candidate: string): boolean {
  return createReadOnlyPathChecker()(candidate)
}
