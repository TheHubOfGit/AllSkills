import { app, BrowserWindow, nativeImage, shell } from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'
import { watch, type FSWatcher } from 'chokidar'
import { registerIpcHandlers } from './ipc'
import { getAllAppSkillDirs, getMasterPath } from './core/config'

let mainWindow: BrowserWindow | null = null
let fileWatcher: FSWatcher | null = null
let watcherDebounceTimer: ReturnType<typeof setTimeout> | null = null
let isQuitting = false

function resolveRuntimeIconPath(): string | undefined {
  const candidates = [
    join(app.getAppPath(), 'build', 'icon.png'),
    join(process.cwd(), 'build', 'icon.png'),
    join(process.resourcesPath, 'icon.png'),
    join(process.resourcesPath, 'build', 'icon.png')
  ]

  return candidates.find((candidate) => existsSync(candidate))
}

function createWindow(): void {
  const iconPath = resolveRuntimeIconPath()

  if (process.platform === 'darwin' && iconPath) {
    const dockIcon = nativeImage.createFromPath(iconPath)
    if (!dockIcon.isEmpty()) {
      app.dock?.setIcon(dockIcon)
    }
  }

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'AllSkills',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: process.platform === 'darwin' ? { x: 18, y: 16 } : undefined,
    backgroundColor: '#0f1117',
    icon: iconPath,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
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
    shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  app.setName('AllSkills')
  registerIpcHandlers()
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

function startFileWatcher(): void {
  const dirs = [getMasterPath(), ...getAllAppSkillDirs()]

  fileWatcher = watch(dirs, {
    ignoreInitial: true,
    depth: 2,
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
}
