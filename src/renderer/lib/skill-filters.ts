import type { SkillInfo } from './types'

export type StatusFilter = 'all' | 'healthy' | 'broken' | 'missing' | 'paused' | 'unlinked' | 'unmanaged'
export type SortOrder = 'name' | 'name-desc' | 'connections' | 'attention'

export function skillState(skill: SkillInfo, apps: Set<string>) {
  const links = Object.entries(skill.links).filter(([app]) => apps.has(app))
  const paused = skill.inactive.filter((app) => apps.has(app)).length
  const broken = links.filter(([, link]) => !link.healthy).length
  return { links: links.length, paused, broken, missing: Boolean(skill.sourceMissing) }
}

export function filterSkills(skills: SkillInfo[], options: {
  query: string; app: string | null; status: StatusFilter; visibleApps: Set<string>; labels: Record<string, string>; sort: SortOrder
}): SkillInfo[] {
  const words = options.query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return skills.filter((skill) => {
    const state = skillState(skill, options.visibleApps)
    const apps = [...Object.keys(skill.links), ...skill.inactive].filter((app) => options.visibleApps.has(app))
    const haystack = [skill.name, skill.description, skill.path, skill.hubPath || '', ...apps, ...apps.map((app) => options.labels[app] || app)].join(' ').toLowerCase()
    if (!words.every((word) => haystack.includes(word))) return false
    if (options.app && !apps.includes(options.app)) return false
    switch (options.status) {
      case 'unmanaged': return false
      case 'missing': return state.missing
      case 'broken': return state.broken > 0
      case 'paused': return state.paused > 0
      case 'healthy': return !state.missing && state.links > 0 && state.broken === 0
      case 'unlinked': return state.links === 0 && state.paused === 0
      default: return true
    }
  }).sort((a, b) => {
    const name = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    if (options.sort === 'name-desc') return -name
    if (options.sort === 'connections') {
      const aState = skillState(a, options.visibleApps), bState = skillState(b, options.visibleApps)
      return (bState.links + bState.paused) - (aState.links + aState.paused) || name
    }
    if (options.sort === 'attention') {
      const rank = (skill: SkillInfo) => {
        const state = skillState(skill, options.visibleApps)
        return state.missing ? 4 : state.broken ? 3 : state.paused ? 2 : !state.links ? 1 : 0
      }
      return rank(b) - rank(a) || name
    }
    return name
  })
}
