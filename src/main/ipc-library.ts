import { shell, type IpcMain } from 'electron'
import * as library from './core/library'
import * as trash from './core/trash'
import * as duplicates from './core/duplicates'
import * as github from './core/github'

/** Only plain documents open directly. Anything that could run is revealed in its folder instead. */
const OPENABLE = /\.(?:md|markdown|txt|json|ya?ml|toml|csv)$/i

async function openFile(name: string, relative: string): Promise<{ revealed: boolean }> {
  const file = library.skillFilePath(name, relative)
  if (!OPENABLE.test(file)) {
    shell.showItemInFolder(file)
    return { revealed: true }
  }
  const error = await shell.openPath(file)
  if (error) throw new Error(error)
  return { revealed: false }
}

const actions: Record<string, (...args: any[]) => unknown> = {
  state: library.getLibraryState,
  listTrash: trash.listTrash,
  restoreTrash: trash.restoreTrash,
  deleteTrash: trash.deleteTrash,
  files: library.getSkillFiles,
  readFile: library.readSkillFile,
  saveMarkdown: library.saveSkillMarkdown,
  openFile,
  updateTags: library.updateTags,
  saveProfile: library.saveProfile,
  deleteProfile: library.deleteProfile,
  planProfile: library.planProfile,
  applyProfile: library.applyProfile,
  pauseEverything: library.pauseEverything,
  switchBack: library.switchBack,
  findDuplicates: duplicates.findDuplicates,
  compareCopies: duplicates.compareCopies,
  mergeDuplicates: duplicates.mergeDuplicates,
  mergeIdentical: duplicates.mergeIdentical,
  githubList: github.listRemoteSkills,
  githubStage: github.stageSkills,
  githubRead: github.readStagedFile,
  githubDiscard: github.discardStaged,
  githubInstall: github.installStaged,
  knownSources: github.findKnownSources,
  connectKnownSources: github.connectKnownSources,
  checkUpdates: github.checkForUpdates,
  stageUpdate: github.stageUpdate,
  finishUpdate: github.finishUpdate
}

export function registerLibraryHandlers(handle: IpcMain['handle']): void {
  for (const [name, action] of Object.entries(actions)) {
    handle(`library:${name}`, async (_event, ...args) => {
      try { return { ok: true, data: await action(...args) } }
      catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) } }
    })
  }
}
