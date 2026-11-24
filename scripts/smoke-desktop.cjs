// Launch the built desktop app with isolated settings, catalog paths and a fixture hub.
// Never point this smoke test at a real skill store.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { app, ipcMain } = require('electron')

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'allskills-desktop-'))
const hub = path.join(fixture, 'hub')
const userData = path.join(fixture, 'settings')
fs.mkdirSync(path.join(hub, 'smoke-skill'), { recursive: true })
fs.mkdirSync(userData, { recursive: true })
fs.writeFileSync(path.join(hub, 'smoke-skill', 'SKILL.md'), '---\ndescription: An isolated desktop smoke test.\n---\n# Smoke test\n')
fs.writeFileSync(path.join(hub, 'manifest.json'), JSON.stringify({version: 1, skills: {'smoke-skill': {type: 'directory', path: 'smoke-skill/', links: {}}}}))
app.setPath('userData', userData)
app.setPath('sessionData', userData)
os.homedir = () => fixture
process.env.SKM_HUB = hub
delete process.env.ELECTRON_RENDERER_URL

const pending = new Set(['skills:list', 'settings:get', 'app:getMasterPath', 'app:getApps'])
let loaded = false
let finished = false
function finish(error) {
  if (finished) return
  finished = true
  clearTimeout(deadline)
  if (error) console.error(error)
  else console.log('Desktop smoke passed: sandboxed renderer, preload, and startup IPC loaded with temporary data.')
  app.exit(error ? 1 : 0)
}
function check() {
  if (loaded && pending.size === 0) setTimeout(() => finish(), 250)
}
const deadline = setTimeout(() => finish(new Error(`Desktop startup timed out; pending IPC: ${[...pending].join(', ')}`)), 15000)
const handle = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (channel, callback) => handle(channel, async (...args) => {
  try {
    const result = await callback(...args)
    if (result?.ok === false) throw new Error(`${channel}: ${result.error}`)
    if (channel === 'skills:list' && !result.data?.skills?.some(skill => skill.name === 'smoke-skill' && skill.hubPath === path.join(hub, 'smoke-skill'))) {
      throw new Error('Desktop did not load the isolated fixture skill.')
    }
    pending.delete(channel)
    check()
    return result
  } catch (error) { finish(error); throw error }
})
app.on('web-contents-created', (_event, contents) => {
  contents.on('preload-error', (_event, _file, error) => finish(error))
  contents.on('render-process-gone', (_event, details) => finish(new Error(JSON.stringify(details))))
  contents.on('did-fail-load', (_event, code, description) => finish(new Error(`${code}: ${description}`)))
  contents.on('did-finish-load', () => {
    if (!contents.getLastWebPreferences().sandbox) return finish(new Error('Renderer sandbox is disabled.'))
    loaded = true
    check()
  })
})
process.on('uncaughtException', finish)
process.on('unhandledRejection', finish)
process.on('exit', () => fs.rmSync(fixture, {recursive: true, force: true}))
require('../out/main/index.js')
