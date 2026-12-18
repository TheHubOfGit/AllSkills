import type { OrphanInfo, SkillInfo } from './types'

export type SkillStatus = 'healthy' | 'broken' | 'missing' | 'paused' | 'unlinked'
export type StatusFilter = 'all' | SkillStatus | 'unmanaged'
export type SortOrder = 'name' | 'name-desc' | 'connections' | 'attention'

export function skillState(skill: SkillInfo, apps: Set<string>, selectedApp?: string | null) {
  const visible = (app: string) => apps.has(app) && (!selectedApp || selectedApp === app)
  const links = Object.entries(skill.links).filter(([app]) => visible(app))
  const paused = skill.inactive.filter(visible).length
  const broken = links.filter(([, link]) => !link.healthy).length
  const missing = Boolean(skill.sourceMissing)
  const status: SkillStatus = missing ? 'missing' : broken ? 'broken' : paused ? 'paused' : links.length ? 'healthy' : 'unlinked'
  return { links: links.length, paused, broken, missing, status }
}

interface FilterOptions {
  query: string
  app: string | null
  status: StatusFilter
  visibleApps: Set<string>
  labels: Record<string, string>
  sort: SortOrder
}

function matches(words: string[], values: (string | undefined)[]) {
  const haystack = values.join(' ').toLowerCase()
  return words.every((word) => haystack.includes(word))
}

function byName(a: { name: string }, b: { name: string }) {
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
}

function filterOutside(skills: OrphanInfo[], options: FilterOptions): OrphanInfo[] {
  const words = options.query.trim().toLowerCase().split(/\s+/)
  return skills.filter((skill) =>
    options.visibleApps.has(skill.app) && (!options.app || skill.app === options.app) &&
    matches(words, [skill.name, skill.description, skill.path, skill.app, skill.source, options.labels[skill.app]])
  ).sort((a, b) => options.sort === 'name-desc' ? byName(b, a) : byName(a, b))
}

export function filterSkills(skills: SkillInfo[], options: FilterOptions): SkillInfo[] {
  const words = options.query.trim().toLowerCase().split(/\s+/)
  return skills.filter((skill) => {
    const apps = [...Object.keys(skill.links), ...skill.inactive].filter((app) => options.visibleApps.has(app))
    if (options.app && !apps.includes(options.app)) return false
    if (!matches(words, [skill.name, skill.description, skill.path, skill.hubPath, ...apps, ...apps.map((app) => options.labels[app])])) return false
    return options.status === 'all' || skillState(skill, options.visibleApps, options.app).status === options.status
  }).sort((a, b) => {
    const name = byName(a, b)
    if (options.sort === 'name-desc') return -name
    if (options.sort === 'connections') {
      const aState = skillState(a, options.visibleApps), bState = skillState(b, options.visibleApps)
      return (bState.links + bState.paused) - (aState.links + aState.paused) || name
    }
    if (options.sort === 'attention') {
      const rank = (skill: SkillInfo) => {
        const state = skillState(skill, options.visibleApps, options.app)
        return state.missing ? 4 : state.broken ? 3 : state.paused ? 2 : !state.links ? 1 : 0
      }
      return rank(b) - rank(a) || name
    }
    return name
  })
}

export function filterLibrary(skills: SkillInfo[], outside: OrphanInfo[], options: FilterOptions) {
  const managed = filterSkills(skills, { ...options, status: 'all' })
  const other = filterOutside(outside, options)
  const counts = { all: managed.length + other.length, healthy: 0, paused: 0, broken: 0, missing: 0, unlinked: 0 }
  const filteredSkills = managed.filter((skill) => {
    const { status } = skillState(skill, options.visibleApps, options.app)
    counts[status]++
    return options.status === 'all' || options.status === status
  })
  const filteredOrphans = options.status === 'all' || options.status === 'unmanaged' ? other : []
  return { filteredSkills, filteredOrphans, counts }
}
