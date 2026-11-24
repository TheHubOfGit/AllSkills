import { app, BrowserWindow, nativeImage } from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'

export type AppIconTheme = 'dark' | 'light'

export function resolveRuntimeIconPath(theme: AppIconTheme): string | undefined {
  const fileName = theme === 'light' ? 'icon-light.png' : 'icon.png'
  const candidates = [
    join(app.getAppPath(), 'build', fileName),
    join(process.cwd(), 'build', fileName),
    join(process.resourcesPath, fileName),
    join(process.resourcesPath, 'build', fileName)
  ]

  return candidates.find((candidate) => existsSync(candidate))
}

export function applyRuntimeAppIcon(theme: AppIconTheme): void {
  const iconPath = resolveRuntimeIconPath(theme)
  if (!iconPath) return

  const icon = nativeImage.createFromPath(iconPath)
  if (icon.isEmpty()) return

  if (process.platform === 'darwin') {
    app.dock?.setIcon(icon)
  }

  for (const window of BrowserWindow.getAllWindows()) {
    window.setIcon(icon)
  }
}
