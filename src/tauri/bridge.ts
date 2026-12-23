import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'

/** The interface the Electron preload script provides, over Tauri. Loaded before the app. */
const request = (channel: string) => (...args: unknown[]): Promise<any> => invoke('request', { channel, args })

const skillManager: Window['skillManager'] = {
  getSkills: request('skills:list'),
  importSkill: request('skills:import'),
  importAll: request('skills:importAll'),
  linkSkill: request('skills:link'),
  unlinkSkill: request('skills:unlink'),
  deactivateSkill: request('skills:deactivate'),
  activateSkill: request('skills:activate'),
  deactivateApp: request('skills:deactivateApp'),
  activateApp: request('skills:activateApp'),
  getAppStatus: request('skills:appStatus'),
  renameSkill: request('skills:rename'),
  removeSkill: request('skills:remove'),
  syncSkills: request('skills:sync'),
  getMasterPath: request('app:getMasterPath'),
  getApps: request('app:getApps'),
  getSettings: request('settings:get'),
  updateSettings: request('settings:update'),
  chooseHubDirectory: request('settings:chooseHubDirectory'),
  chooseSkillPath: request('settings:chooseSkillPath'),
  revealPath: request('app:revealPath'),
  confirm: request('app:confirm'),
  getHubSetupStatus: request('settings:getHubSetupStatus'),
  runHubSetup: request('settings:runHubSetup'),
  dismissHubSetupPrompt: request('settings:dismissHubSetupPrompt'),
  library: (action, ...args) => request(`library:${action}`)(...args),
  onSkillsChanged: (callback) => {
    const stop = listen('skills:changed', () => callback())
    return () => { void stop.then((unlisten) => unlisten()) }
  }
}
window.skillManager = skillManager
// The dialog plugin's version returns a promise, which any plain `if` would read as "yes".
window.confirm = () => false

// Electron drags the window through a CSS property that Safari's engine doesn't have.
document.addEventListener('mousedown', (event) => {
  // safari can fire mousedown on a text node so grab the parent element if needed
  const target = event.target instanceof Element ? event.target : (event.target as Node | null)?.parentElement
  if (event.button !== 0 || !target || !target.closest('.drag-region') || target.closest('.no-drag, button, input, select, a')) return
  event.preventDefault()
  const current = getCurrentWindow()
  void (event.detail === 2 ? current.toggleMaximize() : current.startDragging())
})
