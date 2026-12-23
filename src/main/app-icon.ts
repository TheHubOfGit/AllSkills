import { app, BrowserWindow, nativeImage, type NativeImage } from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'

export type AppIconTheme = 'dark' | 'light'

const iconPathCache = new Map<AppIconTheme, string | undefined>()
const iconImageCache = new Map<AppIconTheme, NativeImage>()
let lastAppliedTheme: AppIconTheme | null = null

export function resolveRuntimeIconPath(theme: AppIconTheme): string | undefined {
  if (iconPathCache.has(theme)) return iconPathCache.get(theme)

  const fileName = theme === 'light' ? 'icon-light.png' : 'icon.png'
  const candidates = [
    join(app.getAppPath(), 'build', fileName),
    join(process.cwd(), 'build', fileName),
    join(process.resourcesPath, fileName),
    join(process.resourcesPath, 'build', fileName)
  ]

  const resolved = candidates.find((candidate) => existsSync(candidate))
  iconPathCache.set(theme, resolved)
  return resolved
}

export function applyRuntimeAppIcon(theme: AppIconTheme, force = false): void {
  if (!force && lastAppliedTheme === theme) return

  let icon = iconImageCache.get(theme)
  if (!icon) {
    const iconPath = resolveRuntimeIconPath(theme)
    if (!iconPath) return
    icon = nativeImage.createFromPath(iconPath)
    if (icon.isEmpty()) return
    iconImageCache.set(theme, icon)
  }

  lastAppliedTheme = theme

  if (process.platform === 'darwin') {
    app.dock?.setIcon(icon)
  }

  for (const window of BrowserWindow.getAllWindows()) {
    window.setIcon(icon)
  }
}
