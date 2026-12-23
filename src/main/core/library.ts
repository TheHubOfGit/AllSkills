import * as path from 'path'
import * as fs from 'fs-extra'
import { randomUUID } from 'crypto'
import { getAppIds, getMasterPath } from './config'
import { ensureSkillIds, loadManifest, saveManifest, type Manifest, type Profile, type Selection, type SkillEntry } from './manifest'
import { FileTransaction, linkLocation, linkPointsTo, managedPath } from './safety'
import { appLinkPaths } from './links'
import { countTrash, moveToTrash } from './trash'
import { pathExists } from './platform'
import { findSkillMarkdown } from './metadata'
import { hashText, listFiles, readFile, resolveInside, type FileContent, type SkillFile } from './content'

/** Skills with this tag are never paused by a profile. */
export const ALWAYS_ON = 'always-on'

function skillAt(name: string): { entry: SkillEntry; source: string } {
  const entry = typeof name === 'string' ? loadManifest().skills[name] : undefined
  if (!entry) throw new Error(`Skill '${name}' not found in the hub.`)
  const source = managedPath(getMasterPath(), entry.path)
  if (!fs.existsSync(source)) throw new Error("This skill's source is missing.")
  return { entry, source }
}

/* Files */

export function getSkillFiles(name: string): { files: SkillFile[]; truncated: boolean; markdown: FileContent | null } {
  const { entry, source } = skillAt(name)
  const file = findSkillMarkdown(source, entry.type === 'directory')
  return { ...listFiles(source), markdown: file ? readFile(source, path.basename(file)) : null }
}

export function readSkillFile(name: string, relative: string): FileContent {
  return readFile(skillAt(name).source, relative)
}

export function skillFilePath(name: string, relative: string): string {
  return resolveInside(skillAt(name).source, relative)
}

export function saveSkillMarkdown(name: string, content: string, expectedHash: string): FileContent {
  if (typeof content !== 'string' || content.length > 512 * 1024) throw new Error('This file is too large to edit here.')
  const { entry, source } = skillAt(name)
  const markdown = findSkillMarkdown(source, entry.type === 'directory')
  if (!markdown) throw new Error('This skill has no SKILL.md to edit.')
  const relative = path.basename(markdown)
  const file = resolveInside(source, relative)
  if (hashText(fs.readFileSync(file)) !== expectedHash) {
    throw new Error('This file changed on disk after you opened it. Nothing was saved. Copy your text, then reopen the skill to see the latest version.')
  }
  const temporary = path.join(path.dirname(file), `.${relative}.${randomUUID()}.tmp`)
  const mode = fs.statSync(file).mode
  const transaction = new FileTransaction()
  try {
    transaction.run(() => {
      fs.writeFileSync(temporary, content, { flag: 'wx', mode })
      moveToTrash(transaction, { name, entry, kind: 'version', file: relative }, file, true)
      fs.renameSync(temporary, file)
    })
  } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary) }
  return readFile(source, relative)
}

/* Tags */

export function normalizeTag(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Tags must be text.')
  const tag = value.trim().toLowerCase().replace(/\s+/g, '-')
  if (!tag || tag.length > 40 || /[,\x00-\x1f]/.test(tag)) throw new Error('Tags must be 1 to 40 characters without commas.')
  return tag
}

export function updateTags(names: string[], add: string[], remove: string[]): void {
  if (![names, add, remove].every(Array.isArray)) throw new Error('Choose skills and tags.')
  const added = add.map(normalizeTag)
  const removed = new Set(remove.map(normalizeTag))
  const manifest = loadManifest()
  for (const name of names) {
    const entry = manifest.skills[name]
    if (!entry) throw new Error(`Skill '${name}' not found in the hub.`)
    const tags = [...new Set([...(entry.tags || []), ...added])].filter((tag) => !removed.has(tag)).sort()
    if (tags.length) entry.tags = tags
    else delete entry.tags
  }
  saveManifest(manifest)
}

/* Profiles */

export interface LinkChange { skill: string; app: string }
export interface ProfilePlan {
  activate: LinkChange[]
  pause: LinkChange[]
  blocked: Array<LinkChange & { reason: string }>
}
export interface ProfileSummary {
  id: string
  name: string
  apps: string[]
  links: number
  skills: number
}
export interface LibraryState {
  profiles: ProfileSummary[]
  activeProfile: string | null
  modified: boolean
  previous: { name: string | null } | null
  trashCount: number
}

function planSelection(manifest: Manifest, apps: string[], selection: Selection, keepAlwaysOn: boolean): ProfilePlan {
  const hub = getMasterPath()
  const plan: ProfilePlan = { activate: [], pause: [], blocked: [] }
  const known = new Set(getAppIds())
  const scope = apps.filter((app) => known.has(app))
  const isWanted = (entry: SkillEntry, app: string): boolean => Boolean(entry.id && selection[entry.id]?.includes(app))
  // Locations this switch frees up can be used by other skills in the same switch.
  const freed = new Set<string>()
  for (const [skill, entry] of Object.entries(manifest.skills)) {
    if (keepAlwaysOn && entry.tags?.includes(ALWAYS_ON)) continue
    for (const app of scope) {
      if (!entry.links[app] || isWanted(entry, app)) continue
      plan.pause.push({ skill, app })
      for (const link of appLinkPaths(app, path.basename(entry.links[app]))) {
        if (linkPointsTo(link, managedPath(hub, entry.path))) freed.add(linkLocation(link))
      }
    }
  }
  const claimed = new Set<string>()
  for (const [skill, entry] of Object.entries(manifest.skills)) {
    const target = managedPath(hub, entry.path)
    for (const app of scope) {
      if (entry.links[app] || !isWanted(entry, app)) continue
      if (!fs.existsSync(target)) { plan.blocked.push({ skill, app, reason: 'Its source is missing.' }); continue }
      const links = appLinkPaths(app, path.basename(entry.inactive?.[app] || target))
      const conflict = links.find((link) => claimed.has(linkLocation(link)) ||
        (pathExists(link) && !linkPointsTo(link, target) && !freed.has(linkLocation(link))))
      if (conflict) { plan.blocked.push({ skill, app, reason: `Another item is already at ${conflict}.` }); continue }
      for (const link of links) claimed.add(linkLocation(link))
      plan.activate.push({ skill, app })
    }
  }
  return plan
}

/** Links that are on now, for the given apps. */
function captureSelection(manifest: Manifest, apps: string[]): Selection {
  ensureSkillIds(manifest)
  const selection: Selection = {}
  for (const entry of Object.values(manifest.skills)) {
    const active = apps.filter((app) => entry.links[app])
    if (active.length) selection[entry.id!] = active
  }
  return selection
}

function applySelection(manifest: Manifest, apps: string[], selection: Selection, profile: string | undefined, keepAlwaysOn = true): ProfilePlan {
  const hub = getMasterPath()
  const plan = planSelection(manifest, apps, selection, keepAlwaysOn)
  const previous = { apps, skills: captureSelection(manifest, apps), profile: manifest.activeProfile }
  const transaction = new FileTransaction()
  transaction.run(() => {
    // Pause first, so a name freed by one skill can be used by another.
    for (const { skill, app } of plan.pause) {
      const entry = manifest.skills[skill]
      const saved = entry.links[app]
      for (const link of appLinkPaths(app, path.basename(saved), saved)) transaction.removeLink(link, managedPath(hub, entry.path))
      delete entry.links[app]
      entry.inactive = { ...entry.inactive, [app]: saved }
    }
    for (const { skill, app } of plan.activate) {
      const entry = manifest.skills[skill]
      const target = managedPath(hub, entry.path)
      const paths = appLinkPaths(app, path.basename(entry.inactive?.[app] || target))
      for (const link of paths) transaction.link(target, link)
      entry.links[app] = paths[0]
      if (entry.inactive) delete entry.inactive[app]
    }
    if (plan.pause.length || plan.activate.length) manifest.previousSelection = previous
    if (profile) manifest.activeProfile = profile
    else delete manifest.activeProfile
    saveManifest(manifest)
  })
  return plan
}

function findProfile(manifest: Manifest, id: string): Profile {
  const profile = manifest.profiles?.find((item) => item.id === id)
  if (!profile) throw new Error('This profile no longer exists.')
  return profile
}

export function getLibraryState(): LibraryState {
  const manifest = loadManifest()
  const profiles = manifest.profiles || []
  const active = profiles.find((profile) => profile.id === manifest.activeProfile)
  const ids = new Set(Object.values(manifest.skills).map((entry) => entry.id))
  const plan = active ? planSelection(manifest, active.apps, active.skills, true) : null
  const previous = manifest.previousSelection
  return {
    profiles: profiles.map(({ id, name, apps, skills }) => {
      const present = Object.entries(skills).filter(([skill]) => ids.has(skill))
      return { id, name, apps, skills: present.length, links: present.reduce((total, [, list]) => total + list.length, 0) }
    }),
    activeProfile: active?.id || null,
    modified: Boolean(plan && (plan.activate.length || plan.pause.length)),
    previous: previous ? { name: profiles.find((profile) => profile.id === previous.profile)?.name || null } : null,
    trashCount: countTrash()
  }
}

export function saveProfile(input: { id?: string; name: string; apps: string[]; tag?: string; capture?: boolean }): string {
  const name = typeof input?.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 60) throw new Error('Give the profile a name of up to 60 characters.')
  const known = new Set(getAppIds())
  const apps = Array.isArray(input.apps) ? [...new Set(input.apps)].filter((app) => known.has(app)) : []
  if (!apps.length) throw new Error('Choose at least one app for this profile.')
  const manifest = loadManifest()
  ensureSkillIds(manifest)
  const profiles = manifest.profiles ??= []
  if (profiles.some((profile) => profile.id !== input.id && profile.name.toLowerCase() === name.toLowerCase())) throw new Error(`A profile named '${name}' already exists.`)
  const tag = input.tag ? normalizeTag(input.tag) : null
  const fromTag = (): Selection => Object.fromEntries(Object.values(manifest.skills)
    .filter((entry) => entry.tags?.includes(tag!)).map((entry) => [entry.id!, [...apps]]))
  if (input.id) {
    const profile = findProfile(manifest, input.id)
    const added = apps.filter((app) => !profile.apps.includes(app))
    if (tag) profile.skills = fromTag()
    else if (input.capture) profile.skills = captureSelection(manifest, apps)
    else {
      // A newly included app starts from its current skills, not from "everything off".
      const current = captureSelection(manifest, added)
      const skills: Selection = {}
      for (const id of new Set([...Object.keys(profile.skills), ...Object.keys(current)])) {
        const list = [...(profile.skills[id] || []).filter((app) => apps.includes(app)), ...(current[id] || [])]
        if (list.length) skills[id] = list
      }
      profile.skills = skills
    }
    profile.name = name
    profile.apps = apps
    saveManifest(manifest)
    return profile.id
  }
  const profile: Profile = { id: randomUUID(), name, apps, skills: tag ? fromTag() : captureSelection(manifest, apps) }
  profiles.push(profile)
  // A profile captured from the current setup is already in effect.
  if (!tag) manifest.activeProfile = profile.id
  saveManifest(manifest)
  return profile.id
}

export function deleteProfile(id: string): void {
  const manifest = loadManifest()
  findProfile(manifest, id)
  manifest.profiles = manifest.profiles!.filter((profile) => profile.id !== id)
  if (manifest.activeProfile === id) delete manifest.activeProfile
  saveManifest(manifest)
}

export function planProfile(id: string): ProfilePlan {
  const manifest = loadManifest()
  const profile = findProfile(manifest, id)
  return planSelection(manifest, profile.apps, profile.skills, true)
}

export function applyProfile(id: string): ProfilePlan {
  const manifest = loadManifest()
  const profile = findProfile(manifest, id)
  return applySelection(manifest, profile.apps, profile.skills, profile.id)
}

export function pauseEverything(): ProfilePlan {
  return applySelection(loadManifest(), getAppIds(), {}, undefined, false)
}

export function switchBack(): ProfilePlan {
  const manifest = loadManifest()
  const previous = manifest.previousSelection
  if (!previous) throw new Error('There is no earlier setup to switch back to.')
  const profile = manifest.profiles?.some((item) => item.id === previous.profile) ? previous.profile : undefined
  return applySelection(manifest, previous.apps, previous.skills, profile, false)
}
