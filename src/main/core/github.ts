import * as path from 'path'
import * as fs from 'fs-extra'
import { randomUUID } from 'crypto'
import { getMasterPath } from './config'
import { loadManifest, saveManifest, type SkillEntry, type SkillOrigin } from './manifest'
import { FileTransaction, managedPath, validateName } from './safety'
import { pathExists } from './platform'
import { replaceContent } from './trash'
import { linkSkill } from './operations'
import { compareContent, contentHash, gitBlobHash, listFiles, readFile, type FileChange, type FileContent, type SkillFile } from './content'
import { readSkillMetadata, skillIssues, type SkillIssue } from './metadata'
import { readInstallerLock } from './installer-lock'

const MAX_FILES = 300
const MAX_BYTES = 25 * 1024 * 1024
const TIMEOUT = 30000

interface TreeEntry { path: string; mode: string; type: string; sha: string; size?: number }
interface Snapshot { repo: string; ref: string; commit: string; entries: TreeEntry[]; root: string }

export interface RemoteSkill { name: string; path: string; tree: string; files: number; size: number; scripts: number; inHub: boolean; problem: string | null }
export interface RemoteListing { repo: string; ref: string; commit: string; skills: RemoteSkill[] }
export interface StagedSkill { name: string; path: string; description: string; files: SkillFile[]; markdown: FileContent | null; issues: SkillIssue[]; inHub: boolean }
export interface UpdateStatus { skill: string; repo: string; state: 'current' | 'available' | 'missing' | 'failed'; edited: boolean; detail?: string }

const staged = new Map<string, { directory: string; skills: Map<string, { source: string; origin: SkillOrigin }>; replaces?: string }>()

function stagingRoot(): string { return path.join(getMasterPath(), '.staging') }

/** Accepts owner/repo and github.com links to a repository, folder or SKILL.md. */
export function parseGitHubSource(input: string): { repo: string; ref: string; path: string } {
  const value = typeof input === 'string' ? input.trim() : ''
  const short = value.match(/^([\w-]+\/[\w.-]+)$/)
  const url = value.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/?#]+)(?:\/([^?#]*))?)?\/?(?:[?#].*)?$/)
  if (short) return { repo: short[1].replace(/\.git$/, ''), ref: '', path: '' }
  if (!url) throw new Error('Paste a GitHub link, such as https://github.com/owner/repository.')
  let folder = ''
  try { folder = decodeURIComponent(url[4] || '') } catch { throw new Error("This link isn't valid.") }
  return { repo: `${url[1]}/${url[2]}`, ref: decodeURIComponent(url[3] || ''), path: folder.replace(/\/+$/, '').replace(/(?:^|\/)SKILL\.md$/i, '') }
}

async function request(url: string): Promise<Response> {
  let response: Response
  try {
    response = await fetch(url, { headers: { 'User-Agent': 'AllSkills', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(TIMEOUT) })
  } catch { throw new Error("GitHub couldn't be reached. Check your connection and try again.") }
  if (response.status === 404 || response.status === 422) throw new Error("GitHub couldn't find that repository, branch or folder. Private repositories aren't supported yet.")
  if (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) {
    const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000
    throw new Error(`GitHub's hourly request limit was reached.${reset ? ` Try again after ${new Date(reset).toLocaleTimeString()}.` : ' Try again later.'}`)
  }
  if (!response.ok) throw new Error(`GitHub returned an error (${response.status}). Try again later.`)
  return response
}

async function loadSnapshot(repo: string, ref: string): Promise<Snapshot> {
  const commit = await (await request(`https://api.github.com/repos/${repo}/commits/${encodeURIComponent(ref || 'HEAD')}`)).json() as { sha: string; commit: { tree: { sha: string } } }
  if (!/^[0-9a-f]{40}$/.test(commit?.sha) || !/^[0-9a-f]{40}$/.test(commit.commit?.tree?.sha)) throw new Error('GitHub returned an unexpected response.')
  const root = commit.commit.tree.sha
  const tree = await (await request(`https://api.github.com/repos/${repo}/git/trees/${root}?recursive=1`)).json() as { tree: TreeEntry[]; truncated: boolean }
  if (!Array.isArray(tree?.tree)) throw new Error('GitHub returned an unexpected response.')
  if (tree.truncated) throw new Error('This repository is too large to list in full.')
  return { repo, ref, commit: commit.sha, entries: tree.tree, root }
}

function filesOf(snapshot: Snapshot, folder: string): TreeEntry[] {
  const prefix = folder ? `${folder}/` : ''
  return snapshot.entries.filter((entry) => entry.type !== 'tree' && entry.path.startsWith(prefix)).map((entry) => ({ ...entry, path: entry.path.slice(prefix.length) }))
}

function treeOf(snapshot: Snapshot, folder: string): string | null {
  return folder ? snapshot.entries.find((entry) => entry.type === 'tree' && entry.path === folder)?.sha || null : snapshot.root
}

function problemWith(name: string, files: TreeEntry[]): string | null {
  try { validateName(name) } catch { return "Its folder name can't be used in the hub." }
  if (files.length > MAX_FILES) return `It has more than ${MAX_FILES} files.`
  if (files.reduce((total, file) => total + (file.size || 0), 0) > MAX_BYTES) return 'It is larger than 25 MB.'
  if (files.some((file) => file.type !== 'blob' || file.mode === '120000')) return 'It contains links or submodules, which are not supported.'
  const names = new Set<string>()
  for (const file of files) {
    if (file.path.split('/').some((part) => !part || part === '.' || part === '..' || part.toLowerCase() === '.git') || /[\\\0]/.test(file.path)) return 'It contains an unsafe file path.'
    if (names.has(file.path.toLowerCase())) return 'It contains file names that differ only by case.'
    names.add(file.path.toLowerCase())
  }
  return null
}

function skillsIn(snapshot: Snapshot, folder: string): RemoteSkill[] {
  const installed = loadManifest().skills
  const hub = getMasterPath()
  const prefix = folder ? `${folder}/` : ''
  const markers = snapshot.entries.filter((entry) => entry.type === 'blob' && /(?:^|\/)SKILL\.md$/i.test(entry.path) &&
    (!folder || entry.path.startsWith(prefix)) && !entry.path.includes('node_modules/'))
  return markers.map((marker): RemoteSkill => {
    const skillPath = marker.path.split('/').slice(0, -1).join('/')
    const name = path.posix.basename(skillPath) || snapshot.repo.split('/')[1]
    const files = filesOf(snapshot, skillPath)
    return {
      name, path: skillPath, tree: treeOf(snapshot, skillPath) || '', files: files.length,
      size: files.reduce((total, file) => total + (file.size || 0), 0),
      scripts: files.filter((file) => file.mode === '100755' || /\.(?:sh|py|js|mjs|cjs|ts|rb|pl|ps1|bat|cmd|command)$/i.test(file.path)).length,
      problem: problemWith(name, files),
      inHub: Boolean(installed[name]) || (!problemWith(name, []) && pathExists(path.join(hub, name)))
    }
  }).sort((a, b) => a.name.localeCompare(b.name))
}

export async function listRemoteSkills(input: string): Promise<RemoteListing> {
  const source = parseGitHubSource(input)
  const snapshot = await loadSnapshot(source.repo, source.ref)
  const skills = skillsIn(snapshot, source.path)
  if (!skills.length) throw new Error(`No skills were found${source.path ? ` in ${source.path}` : ' in this repository'}. A skill is a folder with a SKILL.md file.`)
  return { repo: source.repo, ref: source.ref, commit: snapshot.commit, skills }
}

async function download(snapshot: Snapshot, folder: string, destination: string): Promise<void> {
  const files = filesOf(snapshot, folder)
  const problem = problemWith(path.basename(destination), files)
  if (problem) throw new Error(`'${path.basename(destination)}' can't be installed. ${problem}`)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < files.length) {
      const file = files[next++]
      const remote = [folder, file.path].filter(Boolean).join('/').split('/').map(encodeURIComponent).join('/')
      const response = await request(`https://raw.githubusercontent.com/${snapshot.repo}/${snapshot.commit}/${remote}`)
      const content = Buffer.from(await response.arrayBuffer())
      // GitHub's own hash proves the file matches the commit that was listed.
      if (gitBlobHash(content) !== file.sha) throw new Error(`'${file.path}' didn't download correctly. Try again.`)
      const local = path.join(destination, ...file.path.split('/'))
      if (!local.startsWith(destination + path.sep)) throw new Error('This skill contains an unsafe file path.')
      await fs.ensureDir(path.dirname(local))
      await fs.writeFile(local, content, { flag: 'wx', mode: file.mode === '100755' ? 0o755 : 0o644 })
    }
  }
  await Promise.all(Array.from({ length: Math.min(8, files.length) }, worker))
}

async function stage(snapshot: Snapshot, folders: Array<{ path: string; name: string }>, replaces?: string): Promise<string> {
  const token = randomUUID()
  const directory = path.join(stagingRoot(), token)
  const skills = new Map<string, { source: string; origin: SkillOrigin }>()
  try {
    for (const { path: folder, name } of folders) {
      if (skills.has(name)) throw new Error(`Two of the chosen skills are named '${name}'. Install them separately.`)
      const tree = treeOf(snapshot, folder)
      if (!tree) throw new Error(`'${name}' is no longer in this repository.`)
      validateName(name)
      const source = path.join(directory, name)
      await fs.ensureDir(source)
      await download(snapshot, folder, source)
      skills.set(name, { source, origin: { type: 'github', repo: snapshot.repo, ref: snapshot.ref, path: folder, commit: snapshot.commit, tree, installedAt: new Date().toISOString() } })
    }
  } catch (error) { await fs.remove(directory); throw error }
  staged.set(token, { directory, skills, replaces })
  return token
}

export async function stageSkills(input: string, commit: string, paths: string[]): Promise<{ token: string; skills: StagedSkill[] }> {
  if (!Array.isArray(paths) || !paths.length) throw new Error('Choose at least one skill.')
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('List the repository again.')
  const { repo, ref } = parseGitHubSource(input)
  const snapshot = { ...await loadSnapshot(repo, commit), ref }
  const available = skillsIn(snapshot, '')
  const chosen = paths.map((folder) => {
    const skill = available.find((item) => item.path === folder)
    if (!skill) throw new Error('A chosen skill is no longer in this repository.')
    return skill
  })
  const token = await stage(snapshot, chosen)
  const skills = [...staged.get(token)!.skills].map(([name, { source, origin }]): StagedSkill => {
    const metadata = readSkillMetadata(source, true)
    return {
      name, path: origin.path, description: metadata.description, files: listFiles(source).files,
      markdown: metadata.file ? readFile(source, path.basename(metadata.file)) : null,
      issues: skillIssues(source, true, metadata), inHub: chosen.find((item) => item.name === name)!.inHub
    }
  })
  return { token, skills }
}

function getStaged(token: string) {
  const item = staged.get(token)
  if (!item) throw new Error('This download has expired. Start again.')
  return item
}

export function readStagedFile(token: string, name: string, relative: string): FileContent {
  const skill = getStaged(token).skills.get(name)
  if (!skill) throw new Error('Choose a downloaded skill.')
  return readFile(skill.source, relative)
}

export function discardStaged(token: string): void {
  const item = staged.get(token)
  if (!item) return
  staged.delete(token)
  fs.removeSync(item.directory)
}

/** Downloads left by an earlier session are never installed. */
export function clearStaging(): void {
  staged.clear()
  fs.removeSync(stagingRoot())
}

export function installStaged(token: string, apps: string[]): { installed: string[]; failures: Array<{ name: string; error: string }> } {
  const { skills, replaces } = getStaged(token)
  if (replaces) throw new Error('This download is an update.')
  const hub = getMasterPath()
  if (!fs.existsSync(path.join(hub, 'manifest.json'))) throw new Error('Initialize your skill hub from Settings before installing.')
  const installed: string[] = []
  const failures: Array<{ name: string; error: string }> = []
  for (const [name, { source, origin }] of skills) {
    try {
      const manifest = loadManifest()
      const target = path.join(hub, name)
      if (manifest.skills[name] || pathExists(target)) throw new Error('The hub already has a skill with this name.')
      const transaction = new FileTransaction()
      transaction.run(() => {
        transaction.move(source, target)
        manifest.skills[name] = { type: 'directory', path: `${name}/`, links: {}, origin }
        saveManifest(manifest)
      })
      installed.push(name)
    } catch (error) { failures.push({ name, error: error instanceof Error ? error.message : String(error) }); continue }
    for (const app of apps || []) {
      try { linkSkill(name, app) } catch (error) { failures.push({ name: `${name} in ${app}`, error: error instanceof Error ? error.message : String(error) }) }
    }
  }
  discardStaged(token)
  return { installed, failures }
}

/* Updates */

/** Hub skills another installer recorded a GitHub source for. */
export function findKnownSources(): Array<{ skill: string; repo: string }> {
  const lock = readInstallerLock()
  return Object.entries(loadManifest().skills).flatMap(([skill, entry]) => {
    const record = lock.get(skill)
    return !entry.origin && entry.type === 'directory' && record?.repo && /^[0-9a-f]{40}$/.test(record.tree) ? [{ skill, repo: record.repo }] : []
  })
}

export function connectKnownSources(): number {
  const lock = readInstallerLock()
  const manifest = loadManifest()
  const known = findKnownSources()
  for (const { skill } of known) {
    const record = lock.get(skill)!
    manifest.skills[skill].origin = { type: 'github', repo: record.repo!, ref: '', path: record.path, commit: '', tree: record.tree, installedAt: '' }
  }
  if (known.length) saveManifest(manifest)
  return known.length
}

function isEdited(entry: SkillEntry): boolean {
  const source = managedPath(getMasterPath(), entry.path)
  return !fs.existsSync(source) || contentHash(source) !== entry.origin!.tree
}

export async function checkForUpdates(): Promise<UpdateStatus[]> {
  const tracked = Object.entries(loadManifest().skills).filter(([, entry]) => entry.origin)
  const snapshots = new Map<string, Promise<Snapshot>>()
  return Promise.all(tracked.map(async ([skill, entry]): Promise<UpdateStatus> => {
    const origin = entry.origin!
    const key = `${origin.repo}@${origin.ref}`
    if (!snapshots.has(key)) snapshots.set(key, loadSnapshot(origin.repo, origin.ref))
    const base = { skill, repo: origin.repo }
    try {
      const tree = treeOf(await snapshots.get(key)!, origin.path)
      const edited = isEdited(entry)
      if (!tree) return { ...base, state: 'missing', edited, detail: 'It is no longer in its repository.' }
      return { ...base, state: tree === origin.tree || tree === origin.skippedTree ? 'current' : 'available', edited }
    } catch (error) { return { ...base, state: 'failed', edited: false, detail: error instanceof Error ? error.message : String(error) } }
  }))
}

export async function stageUpdate(skill: string): Promise<{ token: string; edited: boolean; changes: FileChange[] }> {
  const entry = loadManifest().skills[skill]
  if (!entry?.origin) throw new Error(`'${skill}' has no GitHub source.`)
  const snapshot = await loadSnapshot(entry.origin.repo, entry.origin.ref)
  const token = await stage(snapshot, [{ path: entry.origin.path, name: path.basename(managedPath(getMasterPath(), entry.path)) }], skill)
  try {
    const source = [...getStaged(token).skills.values()][0].source
    return { token, edited: isEdited(entry), changes: compareContent(managedPath(getMasterPath(), entry.path), source) }
  } catch (error) { discardStaged(token); throw error }
}

/** replace: use the new version. both: also keep the current one as a separate skill. skip: ignore this version. */
export function finishUpdate(token: string, action: 'replace' | 'both' | 'skip'): { kept: string | null } {
  if (!['replace', 'both', 'skip'].includes(action)) throw new Error('Choose what to do with this update.')
  const item = getStaged(token)
  const skill = item.replaces
  if (!skill) throw new Error('This download is not an update.')
  const { source, origin } = [...item.skills.values()][0]
  const manifest = loadManifest()
  const entry = manifest.skills[skill]
  if (!entry?.origin) throw new Error(`'${skill}' is no longer in the hub.`)
  let kept: string | null = null
  if (action === 'skip') {
    entry.origin.skippedTree = origin.tree
    saveManifest(manifest)
  } else {
    const hub = getMasterPath()
    const transaction = new FileTransaction()
    transaction.run(() => {
      if (action === 'both') {
        let index = 1
        do { kept = `${skill}-local${index > 1 ? `-${index}` : ''}`; index++ } while (manifest.skills[kept] || pathExists(path.join(hub, kept)))
        const target = managedPath(hub, entry.path)
        const copy = path.join(hub, kept)
        transaction.move(target, copy)
        transaction.move(source, target)
        manifest.skills[kept] = { type: 'directory', path: `${kept}/`, links: {}, ...(entry.tags ? { tags: [...entry.tags] } : {}) }
      } else replaceContent(transaction, skill, structuredClone(entry), source)
      entry.origin = origin
      saveManifest(manifest)
    })
  }
  discardStaged(token)
  return { kept }
}
