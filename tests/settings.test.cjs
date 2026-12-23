const assert = require('node:assert/strict')
const fs = require('node:fs')
const Module = require('node:module')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

function loadSettingsFixture(options = {}) {
  const filePath = path.join(__dirname, '..', 'src', 'main', 'settings.ts')
  const source = fs.readFileSync(filePath, 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    },
    fileName: filePath
  })

  let customApps = options.customApps || []
  const migrations = []
  const expired = []
  const builtIns = [
    { id: 'claude', label: 'Claude', primary: '/home/.claude/skills', paths: ['/home/.claude/skills'], source: 'built-in' },
    { id: 'hermes', label: 'Hermes', primary: '/home/.hermes/skills', paths: ['/home/.hermes/skills'], source: 'built-in' }
  ]
  const store = new Map()

  const configMock = {
    LEGACY_HUB: '/home/.agents/skills',
    getHubPathSource: () => 'default',
    getMasterPath: () => '/home/.allskills',
    normalizeHubPath: (value) => path.resolve(String(value)),
    setStoredHubPath: () => {},
    getCustomAppDefinitions: () => customApps,
    normalizeCustomAppDefinitions: (apps) => apps.map((app) => ({ ...app, path: path.resolve(app.path) })),
    setCustomAppDefinitions: (apps) => { customApps = apps },
    getAppDefinitions: () => [
      ...builtIns,
      ...customApps.map((app) => ({ id: app.id, label: app.label, primary: app.path, paths: [app.path], source: 'custom' }))
    ]
  }
  const operationsMock = {
    getManagedAppLinkCount: () => options.linkCount || 0,
    initHub: () => {},
    migrateCustomAppPath: (...args) => migrations.push(args),
    moveHubDirectory: () => {}
  }

  const mod = new Module(filePath, module)
  mod.filename = filePath
  mod.paths = Module._nodeModulePaths(path.dirname(filePath))
  const originalRequire = mod.require.bind(mod)
  mod.require = (request) => {
    if (request === 'electron') return { dialog: {}, shell: {} }
    if (request === './core/trash') return { expireTrash: (days) => expired.push(days) }
    if (request === './core/config') return configMock
    if (request === './core/operations') return operationsMock
    if (request === './core/store') {
      return {
        ElectronStore: class {
          constructor(config) {
            for (const [key, value] of Object.entries(config.defaults || {})) {
              if (!store.has(key)) store.set(key, value)
            }
          }
          get(key) { return store.get(key) }
          set(key, value) { store.set(key, value) }
        }
      }
    }
    return originalRequire(request)
  }
  mod._compile(outputText, filePath)
  return { settings: mod.exports, migrations, expired }
}

test('settings default to all catalog apps visible', () => {
  const { settings } = loadSettingsFixture()
  const result = settings.getAppSettings()

  assert.deepEqual(result.hiddenAppIds, [])
  assert.deepEqual(result.customApps, [])
  assert.equal(result.appIconTheme, 'dark')
  assert.deepEqual(result.appCatalog.map((app) => app.id), ['claude', 'hermes'])
})

test('settings persist a valid app icon theme', () => {
  const { settings } = loadSettingsFixture()
  assert.equal(settings.updateAppSettings({ appIconTheme: 'light' }).appIconTheme, 'light')
  assert.equal(settings.updateAppSettings({ appIconTheme: 'unknown' }).appIconTheme, 'light')
})

test('settings persist only valid unique hidden app ids', () => {
  const { settings } = loadSettingsFixture()
  const result = settings.updateAppSettings({
    hiddenAppIds: ['claude', 'missing', 'claude']
  })

  assert.deepEqual(result.hiddenAppIds, ['claude'])
})

test('custom path changes request managed-link migration before persistence', () => {
  const { settings, migrations } = loadSettingsFixture({
    customApps: [{ id: 'windsurf', label: 'Windsurf', path: '/old/skills' }]
  })

  const result = settings.updateAppSettings({
    customApps: [{ id: 'windsurf', label: 'Windsurf Next', path: '/new/skills' }]
  })

  assert.deepEqual(migrations, [['windsurf', '/old/skills', '/new/skills']])
  assert.equal(result.customApps[0].label, 'Windsurf Next')
  assert.equal(result.customApps[0].path, '/new/skills')
})

test('custom apps with managed links cannot be deleted', () => {
  const { settings } = loadSettingsFixture({
    customApps: [{ id: 'windsurf', label: 'Windsurf', path: '/old/skills' }],
    linkCount: 2
  })

  assert.throws(
    () => settings.updateAppSettings({ customApps: [] }),
    /Remove the 2 active or paused managed links/
  )
})

test('invalid settings do not partially persist appearance changes', () => {
  const { settings } = loadSettingsFixture({
    customApps: [{ id: 'windsurf', label: 'Windsurf', path: '/old/skills' }], linkCount: 2
  })
  assert.throws(() => settings.updateAppSettings({ theme: 'light', customApps: [] }), /Remove the 2/)
  assert.equal(settings.getAppSettings().theme, 'dark')
})

test('malformed settings payloads fail before changing preferences', () => {
  const { settings } = loadSettingsFixture()
  for (const patch of [null, [], { theme: 'light', hiddenAppIds: 'claude' }]) {
    assert.throws(() => settings.updateAppSettings(patch))
    assert.equal(settings.getAppSettings().theme, 'dark')
  }
})

test('trash is kept indefinitely until a supported retention period is chosen', () => {
  const { settings, expired } = loadSettingsFixture()
  assert.equal(settings.getAppSettings().trashRetentionDays, 0)
  assert.throws(() => settings.updateAppSettings({ trashRetentionDays: 1 }), /retention/)
  assert.deepEqual(expired, [])
  assert.equal(settings.updateAppSettings({ trashRetentionDays: 30 }).trashRetentionDays, 30)
  assert.deepEqual(expired, [30])
})
