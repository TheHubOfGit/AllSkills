import type { OrphanInfo, SkillInfo } from './types'

export type SkillStatus = 'healthy' | 'broken' | 'missing' | 'paused' | 'unlinked'
export type StatusFilter = 'all' | SkillStatus | 'unmanaged' | 'issues'
export type SortOrder = 'name' | 'name-desc' | 'connections' | 'attention' | 'cost'

const NAME_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const EMPTY_WORDS: string[] = []

function parseQueryWords(query: string): string[] {
  const trimmed = query.trim()
  return trimmed ? trimmed.toLowerCase().split(/\s+/) : EMPTY_WORDS
}

/** Suggestions alone don't mark a skill for review. */
export function needsReview(skill: SkillInfo): boolean {
  return Boolean(skill.issues?.some((issue) => issue.severity !== 'suggestion'))
}

function matchesStatus(skill: SkillInfo, status: SkillStatus, filter: StatusFilter): boolean {
  return filter === 'all' || (filter === 'issues' ? needsReview(skill) : filter === status)
}

export function skillState(skill: SkillInfo, apps: Set<string>, selectedApp?: string | null) {
  let links = 0
  let broken = 0
  for (const app in skill.links) {
    if (!apps.has(app) || (selectedApp && selectedApp !== app)) continue
    links++
    if (!skill.links[app].healthy) broken++
  }
  let paused = 0
  for (let i = 0; i < skill.inactive.length; i += 1) {
    const app = skill.inactive[i]
    if (apps.has(app) && (!selectedApp || selectedApp === app)) paused++
  }
  const missing = Boolean(skill.sourceMissing)
  const status: SkillStatus = missing ? 'missing' : broken ? 'broken' : paused ? 'paused' : links ? 'healthy' : 'unlinked'
  return { links, paused, broken, missing, status }
}

interface FilterOptions {
  query: string
  tag?: string | null
  app: string | null
  status: StatusFilter
  visibleApps: Set<string>
  labels: Record<string, string>
  sort: SortOrder
}

function matches(words: string[], haystack: string): boolean {
  for (let i = 0; i < words.length; i += 1) {
    if (!haystack.includes(words[i])) return false
  }
  return true
}

function byName(a: { name: string }, b: { name: string }) {
  return NAME_COLLATOR.compare(a.name, b.name)
}

function filterOutside(skills: OrphanInfo[], options: FilterOptions, words: string[]): OrphanInfo[] {
  const hasQuery = words.length > 0
  const matched: OrphanInfo[] = []
  for (let i = 0; i < skills.length; i += 1) {
    const skill = skills[i]
    if (!options.visibleApps.has(skill.app)) continue
    if (options.app && skill.app !== options.app) continue
    if (hasQuery) {
      const label = options.labels[skill.app] || ''
      const haystack = `${skill.name} ${skill.description || ''} ${skill.path} ${skill.app} ${skill.source || ''} ${label}`.toLowerCase()
      if (!matches(words, haystack)) continue
    }
    matched.push(skill)
  }
  if (options.sort === 'cost') return matched.sort((a, b) => (b.listedChars || 0) - (a.listedChars || 0) || byName(a, b))
  return matched.sort(options.sort === 'name-desc' ? (a, b) => byName(b, a) : byName)
}

function skillMatchesAppAndQuery(
  skill: SkillInfo,
  options: FilterOptions,
  words: string[]
): boolean {
  if (options.tag && !skill.tags?.includes(options.tag)) return false
  const visibleApps = options.visibleApps
  const targetApp = options.app
  let hasVisibleTargetApp = !targetApp
  const hasQuery = words.length > 0

  if (!hasQuery && hasVisibleTargetApp) return true

  let haystack = hasQuery ? `${skill.name} ${skill.description} ${skill.path} ${skill.hubPath || ''} ${skill.tags?.join(' ') || ''}` : ''
  for (const app in skill.links) {
    if (!visibleApps.has(app)) continue
    if (targetApp && app === targetApp) hasVisibleTargetApp = true
    if (hasQuery) haystack += ` ${app} ${options.labels[app] || ''}`
  }
  for (let i = 0; i < skill.inactive.length; i += 1) {
    const app = skill.inactive[i]
    if (!visibleApps.has(app)) continue
    if (targetApp && app === targetApp) hasVisibleTargetApp = true
    if (hasQuery) haystack += ` ${app} ${options.labels[app] || ''}`
  }

  if (!hasVisibleTargetApp) return false
  if (hasQuery && !matches(words, haystack.toLowerCase())) return false
  return true
}

function attentionRank(state: ReturnType<typeof skillState>): number {
  return state.missing ? 4 : state.broken ? 3 : state.paused ? 2 : !state.links ? 1 : 0
}

function totalConnections(skill: SkillInfo, visibleApps: Set<string>): number {
  let count = 0
  for (const app in skill.links) {
    if (visibleApps.has(app)) count++
  }
  for (let i = 0; i < skill.inactive.length; i += 1) {
    if (visibleApps.has(skill.inactive[i])) count++
  }
  return count
}

export function filterSkills(skills: SkillInfo[], options: FilterOptions): SkillInfo[] {
  const words = parseQueryWords(options.query)
  const sort = options.sort
  const filterByStatus = options.status !== 'all'
  const prepared: Array<{ skill: SkillInfo; key: number }> = []

  for (let i = 0; i < skills.length; i += 1) {
    const skill = skills[i]
    if (!skillMatchesAppAndQuery(skill, options, words)) continue
    if (filterByStatus || sort === 'attention') {
      const state = skillState(skill, options.visibleApps, options.app)
      if (!matchesStatus(skill, state.status, options.status)) continue
      const key = sort === 'attention'
        ? attentionRank(state)
        : sort === 'connections'
          ? totalConnections(skill, options.visibleApps)
          : 0
      prepared.push({ skill, key })
    } else {
      const key = sort === 'connections' ? totalConnections(skill, options.visibleApps) : 0
      prepared.push({ skill, key })
    }
  }

  if (sort === 'name') {
    prepared.sort((a, b) => byName(a.skill, b.skill))
  } else if (sort === 'name-desc') {
    prepared.sort((a, b) => byName(b.skill, a.skill))
  } else {
    prepared.sort((a, b) => b.key - a.key || byName(a.skill, b.skill))
  }

  return prepared.map((item) => item.skill)
}

export function filterLibrary(skills: SkillInfo[], outside: OrphanInfo[], options: FilterOptions) {
  const words = parseQueryWords(options.query)
  const sort = options.sort
  const counts = { all: 0, healthy: 0, paused: 0, broken: 0, missing: 0, unlinked: 0, issues: 0 }
  const prepared: Array<{ skill: SkillInfo; key: number }> = []
  let managedCount = 0

  for (let i = 0; i < skills.length; i += 1) {
    const skill = skills[i]
    if (!skillMatchesAppAndQuery(skill, options, words)) continue
    managedCount++
    const state = skillState(skill, options.visibleApps, options.app)
    counts[state.status]++
    if (needsReview(skill)) counts.issues++
    if (!matchesStatus(skill, state.status, options.status)) continue
    const key = sort === 'attention'
      ? attentionRank(state)
      : sort === 'connections'
        ? (options.app ? totalConnections(skill, options.visibleApps) : state.links + state.paused)
        : sort === 'cost' ? skill.listedChars || 0 : 0
    prepared.push({ skill, key })
  }

  if (sort === 'name') {
    prepared.sort((a, b) => byName(a.skill, b.skill))
  } else if (sort === 'name-desc') {
    prepared.sort((a, b) => byName(b.skill, a.skill))
  } else {
    prepared.sort((a, b) => b.key - a.key || byName(a.skill, b.skill))
  }

  const other = options.tag ? [] : filterOutside(outside, options, words)
  counts.all = managedCount + other.length
  const filteredSkills = prepared.map((item) => item.skill)
  const filteredOrphans = options.status === 'all' || options.status === 'unmanaged' ? other : []
  return { filteredSkills, filteredOrphans, counts }
}
