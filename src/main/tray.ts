import { Menu, Notification, Tray, dialog, nativeImage, type MenuItemConstructorOptions, type NativeImage } from 'electron'
import { applyProfile, getLibraryState, pauseEverything, switchBack, type ProfilePlan } from './core/library'
import { getSkillsData } from './core/operations'
import { TRAY_ICON, TRAY_ICON_2X } from './tray-icon'

interface TrayActions { open: () => void; quit: () => void; changed: () => void }

let tray: Tray | null = null
let actions: TrayActions | null = null
let shown = ''

function icon(): NativeImage {
  const image = nativeImage.createEmpty()
  image.addRepresentation({ scaleFactor: 1, dataURL: TRAY_ICON })
  image.addRepresentation({ scaleFactor: 2, dataURL: TRAY_ICON_2X })
  image.setTemplateImage(true)
  return image
}

function run(title: string, work: () => ProfilePlan): void {
  try {
    const plan = work()
    const body = `${plan.activate.length} on, ${plan.pause.length} paused${plan.blocked.length ? `. ${plan.blocked.length} couldn't be turned on; open AllSkills for details` : ''}.`
    if (Notification.isSupported()) new Notification({ title, body, silent: true }).show()
  } catch (error) {
    dialog.showErrorBox("Couldn't change your skills", error instanceof Error ? error.message : String(error))
  }
  actions?.changed()
  refreshTray()
}

export function refreshTray(): void {
  if (!tray || !actions) return
  const items: MenuItemConstructorOptions[] = []
  try {
    const state = getLibraryState()
    if (state.profiles.length) {
      items.push({ label: 'Profiles', enabled: false })
      for (const profile of state.profiles) {
        const active = profile.id === state.activeProfile
        items.push({
          label: active && state.modified ? `${profile.name} (modified)` : profile.name,
          type: 'checkbox', checked: active,
          click: () => run(profile.name, () => applyProfile(profile.id))
        })
      }
    } else items.push({ label: 'No profiles yet', enabled: false })
    items.push({ type: 'separator' })
    if (state.previous) items.push({ label: state.previous.name ? `Switch back to ${state.previous.name}` : 'Switch back', click: () => run('Previous setup', switchBack) })
    items.push({ label: 'Pause all skills', click: () => run('All skills paused', pauseEverything) })
    const { skills, broken } = getSkillsData()
    const missing = skills.filter((skill) => skill.sourceMissing).length
    const problems = [broken && `${broken} broken link${broken === 1 ? '' : 's'}`, missing && `${missing} missing source${missing === 1 ? '' : 's'}`].filter(Boolean)
    if (problems.length) items.push({ type: 'separator' }, { label: `⚠ ${problems.join(', ')}`, click: actions.open })
  } catch {
    items.push({ label: "⚠ Your library couldn't be read", click: actions.open })
  }
  items.push({ type: 'separator' }, { label: 'Open AllSkills', click: actions.open }, { label: 'Quit AllSkills', click: actions.quit })
  const next = JSON.stringify(items)
  if (next === shown) return
  shown = next
  tray.setContextMenu(Menu.buildFromTemplate(items))
}

export function updateTray(visible: boolean, next: TrayActions): void {
  actions = next
  if (!visible) {
    tray?.destroy()
    tray = null
    shown = ''
    return
  }
  if (!tray) {
    tray = new Tray(icon())
    tray.setToolTip('AllSkills')
  }
  refreshTray()
}
