import * as fs from 'fs-extra'
import * as path from 'path'
import { parseDocument } from 'yaml'

export type IssueSeverity = 'error' | 'warning' | 'suggestion'
export interface SkillIssue {
  severity: IssueSeverity
  code: string
  message: string
}

export interface SkillMetadata {
  file: string | null
  name: string
  description: string
  /** Characters an app loads up front to know the skill exists. */
  listedChars: number
  /** Characters loaded when the skill is used, excluding bundled files. */
  fullChars: number
  issues: SkillIssue[]
  references: string[]
}

export const SKILL_MARKDOWN_FILENAMES = ['SKILL.md', 'Skill.md', 'skill.md']
const MAX_BYTES = 256 * 1024
const CACHE_LIMIT = 2048
const FRONTMATTER = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/

/** Tolerant fallback, so a skill with imperfect YAML still shows a description. */
function looseField(frontmatter: string, field: string): string {
  const lines = frontmatter.split(/\r?\n/)
  const start = lines.findIndex((line) => line.toLowerCase().startsWith(`${field}:`))
  if (start < 0) return ''
  const first = lines[start].slice(field.length + 1).trim()
  const collected = /^[>|][-+]?\d*$/.test(first) ? [] : [first]
  for (const line of lines.slice(start + 1)) {
    if (line.trim() && !/^\s/.test(line)) break
    collected.push(line.trim())
  }
  return collected.join(' ').trim().replace(/^(["'])([\s\S]*)\1$/, '$2').trim()
}

function firstParagraph(body: string): string {
  const paragraph: string[] = []
  let inCode = false
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith('```')) { inCode = !inCode; continue }
    if (inCode || !line || line.startsWith('#')) {
      if (paragraph.length) break
      continue
    }
    paragraph.push(line)
  }
  return paragraph.join(' ').trim()
}

/** Local files a skill's instructions point at. Placeholders and examples in code blocks are ignored. */
export function findReferences(body: string): string[] {
  const text = body.replace(/^[ \t]*(`{3,}|~{3,})[\s\S]*?^[ \t]*\1[ \t]*$/gm, '')
  const found = new Set<string>()
  const add = (raw: string): void => {
    let target = raw.replace(/^<|>$/g, '').split(/[?#]/)[0]
    try { target = decodeURIComponent(target) } catch { /* Keep the literal path. */ }
    if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target) || /^[/\\~]/.test(target) || /[<>*{}$|]|\.\.\./.test(target)) return
    const normalized = path.posix.normalize(target).replace(/\/$/, '')
    if (normalized === '.' || normalized.startsWith('..')) return
    found.add(normalized)
  }
  const prose = text.replace(/`[^`\n]*`/g, '')
  for (const match of prose.matchAll(/\]\(\s*(<[^>\n]+>|[^)\s]+)(?:\s+["'][^)]*)?\)/g)) {
    // "[title](URL)" is a template, not a file.
    if (/[./]/.test(match[1])) add(match[1])
  }
  for (const match of text.matchAll(/`((?:\.\/)?(?:scripts|references|assets)\/[^`\s]+\.[a-z0-9]+)`/gi)) add(match[1])
  return [...found]
}

export function parseSkillMarkdown(content: string): Omit<SkillMetadata, 'file' | 'fullChars'> {
  const text = content.replace(/^\uFEFF/, '')
  const issues: SkillIssue[] = []
  const match = text.match(FRONTMATTER)
  let name = ''
  let description = ''
  let whenToUse = ''
  if (match) {
    const source = match[1] || ''
    let fields: Record<string, unknown> = {}
    try {
      const document = parseDocument(source, { logLevel: 'silent' })
      if (document.errors.length) throw new Error(document.errors[0].message.split('\n')[0])
      const value: unknown = document.toJS({ maxAliasCount: 20 })
      if (value && typeof value === 'object' && !Array.isArray(value)) fields = value as Record<string, unknown>
      else if (value) throw new Error('Expected a list of fields.')
    } catch (error) {
      const detail = error instanceof Error ? error.message.replace(/:?\s*$/, '') : 'Unknown error'
      issues.push({ severity: 'error', code: 'frontmatter-invalid', message: `The frontmatter isn't valid YAML: ${detail}. Quoting the description often fixes this.` })
      fields = { name: looseField(source, 'name'), description: looseField(source, 'description') }
    }
    const read = (field: string): string => ['string', 'number'].includes(typeof fields[field]) ? String(fields[field]).trim() : ''
    name = read('name')
    description = read('description')
    whenToUse = read('when_to_use')
    if (!name) issues.push({ severity: 'error', code: 'name-missing', message: 'The frontmatter has no name.' })
    if (!description) issues.push({ severity: 'error', code: 'description-missing', message: "The frontmatter has no description, so apps can't tell when to use this skill." })
  } else {
    issues.push(text.startsWith('---')
      ? { severity: 'error', code: 'frontmatter-invalid', message: 'The frontmatter is never closed with a second --- line.' }
      : { severity: 'error', code: 'frontmatter-missing', message: 'The skill has no frontmatter with a name and description.' })
  }
  if (name && (name.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))) {
    issues.push({ severity: 'warning', code: 'name-format', message: `The name '${name.slice(0, 80)}' should use up to 64 lowercase letters, numbers and single hyphens.` })
  }
  if (description.length > 1024) {
    issues.push({ severity: 'warning', code: 'description-long', message: `The description is ${description.length.toLocaleString('en-US')} characters. The limit in the skill format is 1,024.` })
  }
  const lines = text.split('\n').length
  if (lines > 500) {
    issues.push({ severity: 'suggestion', code: 'long', message: `SKILL.md has ${lines.toLocaleString('en-US')} lines. Moving detail into separate files keeps it under the recommended 500.` })
  }
  const body = match ? text.slice(match[0].length) : text
  const shown = description || firstParagraph(body)
  return { name, description: shown.slice(0, 4000), listedChars: name.length + shown.length + whenToUse.length, issues, references: findReferences(body) }
}

const cache = new Map<string, { stamp: string; metadata: SkillMetadata }>()

export function findSkillMarkdown(item: string, isDirectory: boolean): string | null {
  const candidates = isDirectory ? SKILL_MARKDOWN_FILENAMES.map((name) => path.join(item, name)) : [item]
  for (const candidate of candidates) {
    try { if (fs.statSync(candidate).isFile()) return candidate } catch { /* Try the next spelling. */ }
  }
  return null
}

export function readSkillMetadata(item: string, isDirectory: boolean): SkillMetadata {
  const file = findSkillMarkdown(item, isDirectory)
  const empty: SkillMetadata = { file, name: '', description: '', listedChars: 0, fullChars: 0, issues: [], references: [] }
  if (!file) return { ...empty, issues: [{ severity: 'error', code: 'markdown-missing', message: 'This folder has no SKILL.md, so apps will not load it as a skill.' }] }
  try {
    const stat = fs.statSync(file)
    const stamp = `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`
    const cached = cache.get(file)
    if (cached?.stamp === stamp) {
      cache.delete(file)
      cache.set(file, cached)
      return cached.metadata
    }
    const buffer = Buffer.allocUnsafe(Math.min(stat.size, MAX_BYTES))
    const fd = fs.openSync(file, 'r')
    let bytes = 0
    try { bytes = fs.readSync(fd, buffer, 0, buffer.length, 0) } finally { fs.closeSync(fd) }
    const content = buffer.subarray(0, bytes).toString('utf8')
    const metadata: SkillMetadata = { file, ...parseSkillMarkdown(content), fullChars: stat.size > MAX_BYTES ? stat.size : content.length }
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!)
    cache.set(file, { stamp, metadata })
    return metadata
  } catch {
    return { ...empty, issues: [{ severity: 'error', code: 'unreadable', message: "SKILL.md can't be read. Check its permissions." }] }
  }
}

/** Content checks plus the ones that depend on where the skill lives. */
export function skillIssues(item: string, isDirectory: boolean, metadata: SkillMetadata): SkillIssue[] {
  const issues = [...metadata.issues]
  const folder = isDirectory ? path.basename(item) : path.basename(item, path.extname(item))
  if (metadata.name && metadata.name !== folder) {
    issues.push({ severity: 'warning', code: 'name-mismatch', message: `The name '${metadata.name}' doesn't match its ${isDirectory ? 'folder' : 'file'}, '${folder}'.` })
  }
  if (isDirectory) {
    const missing = metadata.references.filter((reference) => !fs.existsSync(path.join(item, reference)))
    if (missing.length) {
      const shown = missing.slice(0, 3).join(', ')
      issues.push({ severity: 'warning', code: 'reference-missing', message: `The instructions mention files that aren't in the skill: ${shown}${missing.length > 3 ? ` and ${missing.length - 3} more` : ''}.` })
    }
  }
  return issues
}
