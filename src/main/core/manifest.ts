import * as fs from 'fs-extra'
import * as path from 'path'
import { getMasterPath } from './config'

const MANIFEST_VERSION = 1

export interface SkillEntry {
  type: string
  path: string
  links: Record<string, string>
  inactive?: Record<string, string>
}

export interface Manifest {
  version: number
  skills: Record<string, SkillEntry>
}

function manifestPath(): string {
  return path.join(getMasterPath(), 'manifest.json')
}

export function loadManifest(): Manifest {
  const mp = manifestPath()
  try {
    if (fs.existsSync(mp)) {
      return fs.readJsonSync(mp) as Manifest
    }
  } catch {
    // corrupt manifest, return empty
  }
  return { version: MANIFEST_VERSION, skills: {} }
}

export function saveManifest(data: Manifest): void {
  const mp = manifestPath()
  fs.ensureDirSync(path.dirname(mp))
  // Atomic write: write to temp file then rename
  const tmpPath = mp + '.tmp'
  fs.writeJsonSync(tmpPath, data, { spaces: 2 })
  fs.renameSync(tmpPath, mp)
}

export function addSkill(
  manifest: Manifest,
  name: string,
  skillType: string = 'directory',
  relPath?: string
): Manifest {
  if (!relPath) {
    relPath = `${name}/`
  }
  manifest.skills[name] = {
    type: skillType,
    path: relPath,
    links: {}
  }
  return manifest
}

export function addLink(
  manifest: Manifest,
  skillName: string,
  app: string,
  linkPath: string
): Manifest {
  if (!manifest.skills[skillName]) {
    throw new Error(`Skill '${skillName}' not found in manifest`)
  }
  manifest.skills[skillName].links[app] = linkPath
  return manifest
}

export function removeLink(
  manifest: Manifest,
  skillName: string,
  app: string
): Manifest {
  if (manifest.skills[skillName]) {
    delete manifest.skills[skillName].links[app]
  }
  return manifest
}

export function removeSkill(manifest: Manifest, name: string): Manifest {
  delete manifest.skills[name]
  return manifest
}

export function deactivateLink(
  manifest: Manifest,
  skillName: string,
  app: string
): Manifest {
  if (!manifest.skills[skillName]) {
    throw new Error(`Skill '${skillName}' not found in manifest`)
  }
  const entry = manifest.skills[skillName]
  const linkPath = entry.links[app]
  if (!linkPath) {
    throw new Error(`No active link for '${skillName}' in '${app}'`)
  }
  delete entry.links[app]
  if (!entry.inactive) entry.inactive = {}
  entry.inactive[app] = linkPath
  return manifest
}

export function activateLink(
  manifest: Manifest,
  skillName: string,
  app: string
): Manifest {
  if (!manifest.skills[skillName]) {
    throw new Error(`Skill '${skillName}' not found in manifest`)
  }
  const entry = manifest.skills[skillName]
  const inactive = entry.inactive || {}
  const linkPath = inactive[app]
  if (!linkPath) {
    throw new Error(`No inactive link for '${skillName}' in '${app}'`)
  }
  delete inactive[app]
  entry.links[app] = linkPath
  return manifest
}

export function renameSkill(
  manifest: Manifest,
  oldName: string,
  newName: string
): Manifest {
  if (!manifest.skills[oldName]) {
    throw new Error(`Skill '${oldName}' not found in manifest`)
  }
  const entry = manifest.skills[oldName]
  delete manifest.skills[oldName]
  entry.path = `${newName}/`
  manifest.skills[newName] = entry
  return manifest
}
