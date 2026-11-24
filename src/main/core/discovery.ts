import * as path from 'path'
import * as fs from 'fs-extra'
import { getAppDiscoveryRoots, getAppIds, type SkillDiscoveryRoot } from './config'
import { canonicalPath } from './safety'
import { listDir } from './platform'

export interface DiscoveredSkill {
  name: string
  path: string
  source: SkillDiscoveryRoot['source']
}

const MARKERS = ['SKILL.md', 'Skill.md', 'skill.md']
const IGNORED = new Set(['node_modules', '__pycache__', 'vendor'])

/** Read installed packages without moving or registering their source files. */
export function discoverReadOnlySkills(app: string): DiscoveredSkill[] {
  const skills: DiscoveredSkill[] = []
  const seen = new Set<string>()
  for (const root of getAppDiscoveryRoots(app)) {
    const visit = (directory: string): void => {
      let location: string
      try {
        if (!fs.statSync(directory).isDirectory()) return
        location = fs.realpathSync(directory)
      } catch { return }
      if (seen.has(location)) return
      seen.add(location)
      if (MARKERS.some((name) => fs.existsSync(path.join(directory, name)))) {
        skills.push({ name: path.basename(directory), path: directory, source: root.source })
        // Some plugins contain a root skill and additional skills in their bundle.
        if (root.source === 'plugin' && fs.existsSync(path.join(directory, 'plugin.json'))) visit(path.join(directory, 'skills'))
        return // Resources and nested examples belong to this skill, not new skills.
      }
      for (const name of listDir(directory).sort()) {
        if (name.startsWith('.') || IGNORED.has(name)) continue
        const candidate = path.join(directory, name)
        if (root.source === 'cli' && /\.md$/i.test(name)) {
          try {
            if (fs.statSync(candidate).isFile()) skills.push({ name: path.basename(name, path.extname(name)), path: candidate, source: root.source })
          } catch { /* A package may be updated while discovery is running. */ }
        } else visit(candidate)
      }
    }
    visit(root.path)
  }
  return skills
}

export function isReadOnlySkillPath(candidate: string): boolean {
  const source = canonicalPath(candidate)
  const requested = path.resolve(candidate)
  const within = (item: string, directory: string) => item === directory || item.startsWith(directory + path.sep)
  return getAppIds().some((app) => {
    if (getAppDiscoveryRoots(app).some((root) => within(requested, path.resolve(root.path)) || within(source, canonicalPath(root.path)))) return true
    // A linked plugin may live in a package cache outside its registration root.
    return discoverReadOnlySkills(app).some((skill) => within(source, canonicalPath(skill.path)))
  })
}
