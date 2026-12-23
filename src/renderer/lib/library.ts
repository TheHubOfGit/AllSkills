import type { LibraryActions, LibraryState, OrphanInfo, SkillInfo } from './types'

export type LibraryCall = <K extends keyof LibraryActions>(action: K, ...args: Parameters<LibraryActions[K]>) => Promise<ReturnType<LibraryActions[K]>>

export const FAVORITE = 'favorite'
export const ALWAYS_ON = 'always-on'
export const EMPTY_LIBRARY: LibraryState = { profiles: [], activeProfile: null, modified: false, previous: null, trashCount: 0 }

/** Read from the library. Changes go through useSkills, which queues them and refreshes. */
export const readLibrary: LibraryCall = async (action, ...args) => {
  if (!window.skillManager) throw new Error('This is available in the desktop app.')
  const result = await window.skillManager.library(action, ...args)
  if (!result.ok) throw new Error(result.error || 'Something went wrong.')
  return result.data
}

export function message(error: unknown): string { return error instanceof Error ? error.message : 'Something went wrong.' }

/* Context cost. Text averages about four characters per token, so every figure is an estimate. */

export function tokens(characters: number): number { return Math.ceil(characters / 4) }

export function formatTokens(count: number): string {
  return `~${count < 1000 ? count : `${(count / 1000).toFixed(count < 10000 ? 1 : 0)}k`}`
}

/** Claude Code shortens each listed description to 1,536 characters. */
const CLAUDE_ENTRY_LIMIT = 1536
/** Claude Code gives the skill list 1% of the context window; this is that share of 200,000 tokens. */
export const CLAUDE_LIST_BUDGET = 2000

export interface AppCost { app: string; total: number; entries: Array<{ name: string; tokens: number; outside: boolean }> }

export function appCosts(skills: SkillInfo[], outside: OrphanInfo[], apps: string[]): AppCost[] {
  return apps.map((app) => {
    const measure = (characters = 0) => tokens(app === 'claude' ? Math.min(characters, CLAUDE_ENTRY_LIMIT) : characters)
    const entries = [
      ...skills.filter((skill) => skill.links[app] && !skill.sourceMissing).map((skill) => ({ name: skill.name, tokens: measure(skill.listedChars), outside: false })),
      ...outside.filter((skill) => skill.app === app).map((skill) => ({ name: skill.name, tokens: measure(skill.listedChars), outside: true }))
    ].filter((entry) => entry.tokens > 0).sort((a, b) => b.tokens - a.tokens)
    return { app, entries, total: entries.reduce((sum, entry) => sum + entry.tokens, 0) }
  }).filter((cost) => cost.entries.length).sort((a, b) => b.total - a.total)
}

export function formatSize(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`
}

export function plural(count: number, one: string, many = `${one}s`): string { return `${count.toLocaleString()} ${count === 1 ? one : many}` }
