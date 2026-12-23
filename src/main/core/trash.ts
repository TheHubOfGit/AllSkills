import * as path from 'path'
import * as fs from 'fs-extra'
import { randomUUID } from 'crypto'
import { getAppIds, getMasterPath } from './config'
import { loadManifest, saveManifest, type Manifest, type SkillEntry } from './manifest'
import { FileTransaction, linkPointsTo, managedPath, validateName } from './safety'
import { appLinkPaths } from './links'
import { pathExists } from './platform'

/** skill: removed by the user. duplicate: replaced by a link. version: content before an edit or update. */
export type TrashKind = 'skill' | 'duplicate' | 'version'

interface TrashRecord {
  name: string
  entry: SkillEntry
  kind?: TrashKind
  removedAt?: string
  originalPath?: string
  /** Set when only this file was kept, rather than the whole skill. */
  file?: string
}

export interface TrashItem {
  id: string
  name: string
  kind: TrashKind
  removedAt: string
  size: number
  apps: string[]
  originalPath?: string
  recoverable: boolean
  nameTaken: boolean
  /** The current name of the skill an earlier version belongs to. */
  versionOf?: string
}

const ID = /^\d{10,16}-[0-9a-f-]{36}$/i

function trashRoot(): string { return path.join(getMasterPath(), '.trash') }

function itemDirectory(id: unknown): string {
  if (typeof id !== 'string' || !ID.test(id)) throw new Error('Unknown trash item.')
  const directory = path.join(trashRoot(), id)
  if (!fs.existsSync(path.join(directory, 'entry.json'))) throw new Error('This item is no longer in the trash.')
  return directory
}

export function moveToTrash(transaction: FileTransaction, record: TrashRecord, source: string | null, copy = false): string {
  const id = `${Date.now()}-${randomUUID()}`
  const directory = path.join(trashRoot(), id)
  fs.ensureDirSync(directory)
  transaction.onRollback(() => {
    // Never delete content whose own rollback failed.
    if (fs.readdirSync(directory).every((name) => name === 'entry.json')) fs.removeSync(directory)
  })
  fs.writeJsonSync(path.join(directory, 'entry.json'), { kind: 'skill', removedAt: new Date().toISOString(), ...record }, { spaces: 2 })
  if (source) {
    const destination = path.join(directory, path.basename(source))
    if (copy) {
      fs.copySync(source, destination)
      transaction.onRollback(() => fs.removeSync(destination))
    } else transaction.move(source, destination)
  }
  return id
}

function readRecord(directory: string): TrashRecord {
  const record = fs.readJsonSync(path.join(directory, 'entry.json')) as TrashRecord
  validateName(record?.name)
  if (!record.entry || typeof record.entry !== 'object' || typeof record.entry.path !== 'string') throw new Error('The recovery record is damaged.')
  return record
}

function contentPath(directory: string): string | null {
  const name = fs.readdirSync(directory).find((item) => item !== 'entry.json' && item !== '.DS_Store')
  return name ? path.join(directory, name) : null
}

function sizeOf(item: string): number {
  const stat = fs.lstatSync(item)
  if (!stat.isDirectory()) return stat.size
  return fs.readdirSync(item).reduce((total, name) => total + sizeOf(path.join(item, name)), 0)
}

function findById(manifest: Manifest, id?: string): [string, SkillEntry] | undefined {
  return id ? Object.entries(manifest.skills).find(([, entry]) => entry.id === id) : undefined
}

function trashIds(): string[] {
  try { return fs.readdirSync(trashRoot()).filter((id) => ID.test(id)) } catch { return [] }
}

export function countTrash(): number { return trashIds().length }

export function listTrash(): TrashItem[] {
  const manifest = loadManifest()
  const hub = getMasterPath()
  const items: TrashItem[] = []
  for (const id of trashIds()) {
    const directory = path.join(trashRoot(), id)
    try {
      const record = readRecord(directory)
      const content = contentPath(directory)
      const kind = record.kind || 'skill'
      const owner = kind === 'version' ? findById(manifest, record.entry.id) : undefined
      items.push({
        id,
        name: record.name,
        kind,
        removedAt: record.removedAt || new Date(Number(id.split('-')[0])).toISOString(),
        size: content ? sizeOf(content) : 0,
        apps: Object.keys(record.entry.links || {}),
        originalPath: record.originalPath,
        recoverable: Boolean(content) && (kind !== 'version' || Boolean(owner)),
        nameTaken: kind !== 'version' && (Boolean(manifest.skills[record.name]) || pathExists(managedPath(hub, record.entry.path))),
        versionOf: owner?.[0]
      })
    } catch {
      items.push({ id, name: 'Unreadable item', kind: 'skill', removedAt: new Date(Number(id.split('-')[0])).toISOString(), size: 0, apps: [], recoverable: false, nameTaken: false })
    }
  }
  return items.sort((a, b) => b.removedAt.localeCompare(a.removedAt))
}

/** Put different content in a skill's place, keeping the current content recoverable. App links stay valid. */
export function replaceContent(transaction: FileTransaction, name: string, entry: SkillEntry, replacement: string): string {
  const target = managedPath(getMasterPath(), entry.path)
  const id = moveToTrash(transaction, { name, entry, kind: 'version' }, target)
  transaction.move(replacement, target)
  return id
}

function restoreVersion(directory: string, record: TrashRecord, content: string): { name: string; paused: string[] } {
  const manifest = loadManifest()
  const owner = findById(manifest, record.entry.id)
  if (!owner) throw new Error(`'${record.name}' is no longer in the hub. Restore the skill first.`)
  const [name, entry] = owner
  const target = managedPath(getMasterPath(), entry.path)
  const transaction = new FileTransaction()
  transaction.run(() => {
    if (record.file) {
      const file = fs.statSync(target).isDirectory() ? path.join(target, record.file) : target
      if (pathExists(file)) moveToTrash(transaction, { name, entry, kind: 'version', file: record.file }, file)
      transaction.move(content, file)
    } else {
      replaceContent(transaction, name, entry, content)
      if (record.entry.origin) entry.origin = record.entry.origin
      saveManifest(manifest)
    }
  })
  fs.removeSync(directory)
  return { name, paused: [] }
}

export function restoreTrash(id: string, newName?: string): { name: string; paused: string[] } {
  const directory = itemDirectory(id)
  const record = readRecord(directory)
  const content = contentPath(directory)
  if (!content) throw new Error("This skill's files were already missing when it was removed, so only its record remains.")
  if (record.kind === 'version') return restoreVersion(directory, record, content)

  const hub = getMasterPath()
  const manifest = loadManifest()
  const name = newName?.trim() || record.name
  validateName(name)
  const isFile = fs.statSync(content).isFile()
  const extension = isFile ? path.extname(content) : ''
  const fileName = name === record.name ? path.basename(content) : name.endsWith(extension) ? name : name + extension
  const target = managedPath(hub, fileName)
  if (manifest.skills[name] || pathExists(target)) throw new Error(`A skill named '${name}' already exists. Choose another name to keep both.`)

  const saved = record.entry
  const entry: SkillEntry = { ...saved, type: isFile ? 'file' : 'directory', path: fileName + (isFile ? '' : '/'), links: {}, inactive: { ...saved.inactive } }
  if (entry.id && findById(manifest, entry.id)) delete entry.id
  delete entry.sourceLinks
  const paused: string[] = []
  const apps = new Set(getAppIds())
  const transaction = new FileTransaction()
  transaction.run(() => {
    transaction.move(content, target)
    for (const [app, link] of Object.entries(saved.links || {})) {
      if (!apps.has(app)) continue
      const paths = appLinkPaths(app, path.basename(link))
      if (paths.every((item) => !pathExists(item) || linkPointsTo(item, target))) {
        for (const item of paths) transaction.link(target, item)
        entry.links[app] = paths[0]
      } else {
        entry.inactive![app] = paths[0]
        paused.push(app)
      }
    }
    const sourceLinks = (saved.sourceLinks || []).filter((link) => !pathExists(link))
    for (const link of sourceLinks) transaction.link(target, link)
    if (sourceLinks.length) entry.sourceLinks = sourceLinks
    manifest.skills[name] = entry
    saveManifest(manifest)
  })
  fs.removeSync(directory)
  return { name, paused }
}

export function deleteTrash(ids: string[]): number {
  if (!Array.isArray(ids)) throw new Error('Choose items to delete.')
  const directories = ids.map(itemDirectory)
  for (const directory of directories) fs.removeSync(directory)
  return directories.length
}

/** Zero days keeps everything. */
export function expireTrash(days: number, now = Date.now()): number {
  if (!Number.isInteger(days) || days <= 0) return 0
  const cutoff = now - days * 86400000
  const expired = trashIds().filter((id) => Number(id.split('-')[0]) < cutoff)
  for (const id of expired) fs.removeSync(path.join(trashRoot(), id))
  return expired.length
}

