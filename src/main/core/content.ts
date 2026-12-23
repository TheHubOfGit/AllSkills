import * as path from 'path'
import * as fs from 'fs-extra'
import { createHash } from 'crypto'
import { pathExists } from './platform'

const IGNORED = new Set(['.DS_Store', '.git', 'node_modules', '__pycache__', 'Thumbs.db'])
const MAX_FILES = 500
const MAX_TEXT = 512 * 1024
const SCRIPT = /\.(?:sh|bash|zsh|fish|command|py|rb|pl|js|mjs|cjs|ts|tsx|jsx|ps1|bat|cmd|php|lua|swift|go|rs|applescript|scpt)$/i

export type FileKind = 'text' | 'script' | 'binary'
export interface SkillFile { path: string; size: number; kind: FileKind }
export interface FileContent { path: string; content: string; hash: string; truncated: boolean; kind: FileKind }
export interface FileChange { path: string; change: 'added' | 'removed' | 'changed'; before: string | null; after: string | null; script: boolean }

export function hashText(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex')
}

export function gitBlobHash(content: Buffer): string {
  return createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex')
}

function gitObject(item: string, stat: fs.Stats): { mode: string; hash: string } | null {
  if (stat.isSymbolicLink()) return { mode: '120000', hash: gitBlobHash(Buffer.from(fs.readlinkSync(item))) }
  if (stat.isFile()) return { mode: stat.mode & 0o100 ? '100755' : '100644', hash: gitBlobHash(fs.readFileSync(item)) }
  if (!stat.isDirectory()) return null
  const hash = gitTreeHash(item)
  return hash ? { mode: '40000', hash } : null
}

/** The hash Git gives this folder. Lets local content be compared with GitHub without downloading it. */
export function gitTreeHash(directory: string): string | null {
  const entries: Array<{ key: string; name: string; mode: string; hash: string }> = []
  for (const name of fs.readdirSync(directory)) {
    if (IGNORED.has(name)) continue
    const item = path.join(directory, name)
    const object = gitObject(item, fs.lstatSync(item))
    if (object) entries.push({ ...object, name, key: object.mode === '40000' ? `${name}/` : name })
  }
  if (!entries.length) return null
  entries.sort((a, b) => Buffer.compare(Buffer.from(a.key), Buffer.from(b.key)))
  const body = Buffer.concat(entries.flatMap((entry) => [Buffer.from(`${entry.mode} ${entry.name}\0`), Buffer.from(entry.hash, 'hex')]))
  return createHash('sha1').update(`tree ${body.length}\0`).update(body).digest('hex')
}

/** One hash for a folder or single-file skill. */
export function contentHash(item: string): string {
  const stat = fs.statSync(item)
  return (stat.isDirectory() ? gitTreeHash(item) : gitBlobHash(fs.readFileSync(item))) || 'empty'
}

function isBinary(buffer: Buffer): boolean { return buffer.subarray(0, 8000).includes(0) }

function readStart(file: string, length: number): Buffer {
  const buffer = Buffer.alloc(length)
  const fd = fs.openSync(file, 'r')
  try { return buffer.subarray(0, fs.readSync(fd, buffer, 0, length, 0)) } finally { fs.closeSync(fd) }
}

function kindOf(file: string, stat: fs.Stats): FileKind {
  const start = readStart(file, 8000)
  if (isBinary(start)) return 'binary'
  if (SCRIPT.test(file) || start.subarray(0, 2).toString() === '#!' || (process.platform !== 'win32' && stat.mode & 0o111)) return 'script'
  return 'text'
}

export function listFiles(root: string): { files: SkillFile[]; truncated: boolean } {
  const files: SkillFile[] = []
  let truncated = false
  const visit = (directory: string, prefix: string): void => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (IGNORED.has(entry.name)) continue
      if (files.length >= MAX_FILES) { truncated = true; return }
      const item = path.join(directory, entry.name)
      if (entry.isDirectory()) visit(item, `${prefix}${entry.name}/`)
      else if (entry.isFile()) {
        const stat = fs.statSync(item)
        files.push({ path: prefix + entry.name, size: stat.size, kind: kindOf(item, stat) })
      }
    }
  }
  const stat = fs.statSync(root)
  if (stat.isDirectory()) visit(root, '')
  else files.push({ path: path.basename(root), size: stat.size, kind: kindOf(root, stat) })
  return { files, truncated }
}

/** Resolve a file inside a skill, refusing traversal and links that lead outside it. */
export function resolveInside(root: string, relative: string): string {
  if (typeof relative !== 'string' || !relative || relative.includes('\0') || path.isAbsolute(relative)) throw new Error('Choose a file in this skill.')
  const realRoot = fs.realpathSync(root)
  if (fs.statSync(realRoot).isFile()) {
    if (relative !== path.basename(root)) throw new Error('Choose a file in this skill.')
    return realRoot
  }
  const file = path.resolve(realRoot, relative)
  if (!file.startsWith(realRoot + path.sep)) throw new Error('Choose a file in this skill.')
  if (!pathExists(file)) throw new Error(`'${relative}' no longer exists.`)
  const real = fs.realpathSync(file)
  if (!real.startsWith(realRoot + path.sep)) throw new Error(`'${relative}' links to a file outside this skill.`)
  return real
}

export function readFile(root: string, relative: string): FileContent {
  const file = resolveInside(root, relative)
  const stat = fs.statSync(file)
  if (!stat.isFile()) throw new Error('Choose a file in this skill.')
  const kind = kindOf(file, stat)
  if (kind === 'binary') return { path: relative, content: '', hash: '', truncated: false, kind }
  const truncated = stat.size > MAX_TEXT
  const buffer = truncated ? readStart(file, MAX_TEXT) : fs.readFileSync(file)
  return { path: relative, content: buffer.toString('utf8'), hash: truncated ? '' : hashText(buffer), truncated, kind }
}

/** File-level differences. Text is included for display; binaries and very large files are only named. */
export function compareContent(before: string, after: string): FileChange[] {
  const read = (root: string): Map<string, SkillFile> => {
    const listing = listFiles(root)
    if (listing.truncated) throw new Error(`This skill has more than ${MAX_FILES} files, which is too many to compare here.`)
    // Two single-file skills are the same document whatever they are called.
    if (fs.statSync(root).isFile()) return new Map([['SKILL.md', { ...listing.files[0], path: path.basename(root) }]])
    return new Map(listing.files.map((file) => [file.path, file]))
  }
  const left = read(before)
  const right = read(after)
  const changes: FileChange[] = []
  const text = (root: string, file?: SkillFile): string | null => {
    if (!file || file.kind === 'binary' || file.size > MAX_TEXT) return null
    return readFile(root, file.path).content
  }
  for (const name of [...new Set([...left.keys(), ...right.keys()])].sort()) {
    const a = left.get(name)
    const b = right.get(name)
    if (a && b && a.size === b.size) {
      if (fs.readFileSync(resolveInside(before, a.path)).equals(fs.readFileSync(resolveInside(after, b.path)))) continue
    }
    changes.push({ path: name, change: !a ? 'added' : !b ? 'removed' : 'changed', before: text(before, a), after: text(after, b), script: a?.kind === 'script' || b?.kind === 'script' })
  }
  return changes
}
