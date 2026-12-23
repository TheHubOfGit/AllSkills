import * as path from 'path'
import { getAppIds, getAppLinkPaths } from './config'
import { uniqueLinkPaths, validateName } from './safety'

export function appLinkPaths(
  app: string,
  linkName: string,
  savedPath?: string,
  appIdSet?: Set<string>,
  canonicalCache?: Map<string, string>
): string[] {
  validateName(app, 'App identifier')
  validateName(linkName, 'Link name')
  if (appIdSet ? !appIdSet.has(app) : !getAppIds().includes(app)) {
    throw new Error(`Unknown app '${app}'. Check Settings before retrying.`)
  }
  const paths = getAppLinkPaths(app, linkName)
  // Only operate on destinations belonging to this app's configured directories.
  if (savedPath && !paths.some((candidate) => path.resolve(candidate) === path.resolve(savedPath))) {
    throw new Error(`The saved link for '${app}' is outside its configured skill directories.`)
  }
  return uniqueLinkPaths(paths, canonicalCache)
}
