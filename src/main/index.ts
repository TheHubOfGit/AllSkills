import { app, BrowserWindow, shell } from 'electron'
import { join } from 'path'
import { watch, type FSWatcher } from 'chokidar'
import { registerIpcHandlers } from './ipc'
import { getAllAppSkillDirs, getMasterPath } from './core/config'
import { getAppSettings } from './settings'
import { applyRuntimeAppIcon, resolveRuntimeIconPath } from './app-icon'

let mainWindow: BrowserWindow | null = null
let fileWatcher: FSWatcher | null = null
let watcherDebounceTimer: ReturnType<typeof setTimeout> | null = null
let isQuitting = false

function createWindow(): void {
  const iconTheme = getAppSettings().appIconTheme
  const iconPath = resolveRuntimeIconPath(iconTheme)

  mainWindow = new BrowserWindow({
    width: 1360,
    show: false,
    height: 800,
    minWidth: 760,
    minHeight: 600,
    title: 'AllSkills',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 18, y: 16 } : undefined,
    backgroundColor: '#0f1117',
    icon: iconPath,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    applyRuntimeAppIcon(iconTheme)
    mainWindow?.show()
  })

  mainWindow.on('closed', () => {
    if (watcherDebounceTimer) {
      clearTimeout(watcherDebounceTimer)
      watcherDebounceTimer = null
    }
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      if (/^https?:$/.test(new URL(url).protocol)) {
        void shell.openExternal(url).catch((error) => console.error('Unable to open external link', error))
      }
    } catch { /* Ignore invalid external URLs. */ }
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault())
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault())
  mainWindow.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  mainWindow.webContents.session.setPermissionCheckHandler(() => false)

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

const hasInstanceLock = app.requestSingleInstanceLock()
if (!hasInstanceLock) app.quit()
app.on('second-instance', () => {
  if (mainWindow?.isMinimized()) mainWindow.restore()
  mainWindow?.show()
  mainWindow?.focus()
})

if (hasInstanceLock) app.whenReady().then(() => {
  app.setName('AllSkills')
  registerIpcHandlers(() => mainWindow, updateWatchedPaths)
  createWindow()
  startFileWatcher()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', async (event) => {
  // The watcher.close() in chokidar is async. The first time `before-quit` fires
  // we hold the quit, dispose watchers/timers, then re-issue app.quit() so the
  // process can exit cleanly without leaving timer callbacks holding stale
  // references to a destroyed BrowserWindow / webContents.
  if (isQuitting) return
  isQuitting = true
  event.preventDefault()

  if (watcherDebounceTimer) {
    clearTimeout(watcherDebounceTimer)
    watcherDebounceTimer = null
  }

  if (fileWatcher) {
    try {
      await fileWatcher.close()
    } catch {
      // ignore — best-effort teardown
    }
    fileWatcher = null
  }

  app.quit()
})

const IGNORED_PATH_RE = /(?:^|[/\\])(?:node_modules|\.git)(?:[/\\]|$)|manifest\.json\..*\.tmp$/
let watchedTrashDir = ''
let watchedPaths = new Set<string>()

function startFileWatcher(): void {
  const masterPath = getMasterPath()
  watchedTrashDir = join(masterPath, '.trash')
  const dirs = [masterPath, ...getAllAppSkillDirs()]
  watchedPaths = new Set(dirs)

  fileWatcher = watch(dirs, {
    ignoreInitial: true,
    followSymlinks: false,
    ignored: (candidate) => candidate.includes(watchedTrashDir) || IGNORED_PATH_RE.test(candidate),
    depth: 4,
    ignorePermissionErrors: true
  })

  const notify = (): void => {
    if (watcherDebounceTimer) clearTimeout(watcherDebounceTimer)
    watcherDebounceTimer = setTimeout(() => {
      watcherDebounceTimer = null
      // Guard: the debounce can fire between window close and chokidar close.
      // Without this check we'd call .send() on a destroyed webContents
      // and crash with "Object has been destroyed".
      if (isQuitting) return
      if (!mainWindow || mainWindow.isDestroyed()) return
      if (mainWindow.webContents.isDestroyed()) return
      mainWindow.webContents.send('skills:changed')
    }, 500)
  }

  fileWatcher.on('add', notify)
  fileWatcher.on('unlink', notify)
  fileWatcher.on('addDir', notify)
  fileWatcher.on('unlinkDir', notify)
  fileWatcher.on('change', notify)
  fileWatcher.on('error', (error) => console.error('Skill watcher error:', error))
}

function updateWatchedPaths(): void {
  if (!fileWatcher || isQuitting) return
  const masterPath = getMasterPath()
  watchedTrashDir = join(masterPath, '.trash')
  const next = new Set([masterPath, ...getAllAppSkillDirs()])
  const previous = watchedPaths.size ? watchedPaths : new Set(fileWatcher.getWatched ? Object.keys(fileWatcher.getWatched()) : [])
  const removed = [...previous].filter((directory) => !next.has(directory))
  fileWatcher.add([...next])
  if (removed.length) fileWatcher.unwatch(removed)
  watchedPaths = next
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send('skills:changed')
  }
}
