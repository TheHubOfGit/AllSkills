import { app, BrowserWindow, shell } from 'electron'
import { join } from 'path'
import { registerIpcHandlers } from './ipc'
import { getAllAppSkillDirs, getMasterPath } from './core/config'
import { applyTrashRetention, getAppSettings } from './settings'
import { clearStaging } from './core/github'
import { refreshTray, updateTray } from './tray'
import { applyRuntimeAppIcon, resolveRuntimeIconPath } from './app-icon'
import { watchFolders, type FolderWatcher } from './watcher'

let mainWindow: BrowserWindow | null = null
let folderWatcher: FolderWatcher | null = null
let isQuitting = false

/** With the window closed, the app lives in the menu bar alone. Without a menu bar item the Dock stays, as the only way back. */
function setDockVisible(visible: boolean): void {
  if (process.platform !== 'darwin' || !app.dock || visible === app.dock.isVisible()) return
  if (!visible) { app.dock.hide(); return }
  void app.dock.show().then(() => {
    // macOS shows the bundled icon again, behind other apps' windows.
    applyRuntimeAppIcon(getAppSettings().appIconTheme, true)
    if (mainWindow) app.focus({ steal: true })
  })
}

function createWindow(): void {
  setDockVisible(true)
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
    mainWindow = null
    if (isQuitting) return
    // Drop anything downloaded for a review that was never finished.
    try { clearStaging() } catch (error) { console.error('Unable to clear unfinished downloads:', error) }
    if (getAppSettings().showMenuBar) setDockVisible(false)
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
function showWindow(): void {
  if (!mainWindow) { createWindow(); return }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

app.on('second-instance', () => { if (app.isReady()) showWindow() })

function notifyRenderer(): void {
  // The window can close while a change is still settling.
  if (isQuitting || !mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return
  mainWindow.webContents.send('skills:changed')
}

function syncTray(): void {
  updateTray(getAppSettings().showMenuBar, { open: showWindow, quit: () => app.quit(), changed: notifyRenderer })
}

if (hasInstanceLock) app.whenReady().then(() => {
  app.setName('AllSkills')
  registerIpcHandlers(() => mainWindow, () => { updateWatchedPaths(); syncTray() })
  try { clearStaging() } catch (error) { console.error('Unable to clear unfinished downloads:', error) }
  applyTrashRetention()
  // Opened at login, the menu bar item is enough until the window is wanted.
  if (!(process.platform === 'darwin' && getAppSettings().showMenuBar && app.getLoginItemSettings().wasOpenedAtLogin)) createWindow()
  else setDockVisible(false)
  syncTray()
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

app.on('before-quit', () => {
  isQuitting = true
  folderWatcher?.close()
  folderWatcher = null
})

const watchedFolders = (): string[] => [getMasterPath(), ...getAllAppSkillDirs()]

function startFileWatcher(): void {
  folderWatcher = watchFolders(watchedFolders(), () => { notifyRenderer(); refreshTray() })
}

function updateWatchedPaths(): void {
  if (!folderWatcher) return
  folderWatcher.update(watchedFolders())
  notifyRenderer()
}
