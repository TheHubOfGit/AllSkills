const assert = require('node:assert/strict')
const fs = require('node:fs')
const Module = require('node:module')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

function loadConfigModule() {
  const filePath = path.join(__dirname, '..', 'src', 'main', 'core', 'config.ts')
  const source = fs.readFileSync(filePath, 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    },
    fileName: filePath
  })

  const mod = new Module(filePath, module)
  mod.filename = filePath
  mod.paths = Module._nodeModulePaths(path.dirname(filePath))

  const originalRequire = mod.require.bind(mod)
  mod.require = (request) => {
    if (request === './store') {
      return {
        ElectronStore: class {
          get() {
            return undefined
          }

          set() {}
        }
      }
    }
    return originalRequire(request)
  }

  mod._compile(outputText, filePath)
  return mod.exports
}

test('Antigravity keeps the legacy identifier and includes all global skill locations', () => {
  const config = loadConfigModule()
  const home = os.homedir()

  assert.deepEqual(config.getAppSkillDirs('gemini'), [
    path.join(home, '.gemini', 'config', 'skills'),
    path.join(home, '.gemini', 'antigravity', 'skills'),
    path.join(home, '.gemini', 'skills'),
  ])
  assert.equal(config.resolveAppPath('gemini'), path.join(home, '.gemini', 'config', 'skills'))
  assert.equal(config.getAppDefinitions().find((app) => app.id === 'gemini').label, 'Antigravity')
  assert.equal(config.getAppDefinitions().filter((app) => app.label === 'Gemini').length, 0)
  assert.equal(config.detectAppFromPath(path.join(home, '.gemini', 'antigravity', 'skills', 'planning')), 'gemini')
})

test('Antigravity plugin, built-in and CLI roots are watched but not link destinations', () => {
  const config = loadConfigModule()
  const roots = config.getAppDiscoveryRoots('gemini')
  assert.deepEqual(roots.map((root) => root.source), ['plugin', 'built-in', 'cli', 'plugin'])
  for (const root of roots) {
    assert.ok(config.getAllAppSkillDirs().includes(root.path))
    assert.ok(!config.getAppSkillDirs('gemini').includes(root.path))
    assert.ok(!config.getAppLinkPaths('gemini', 'example').includes(path.join(root.path, 'example')))
  }
})

test('detectAppFromPath recognizes gemini config skills as gemini', () => {
  const config = loadConfigModule()
  const skillPath = path.join(
    os.homedir(),
    '.gemini',
    'config',
    'skills',
    'planning',
    'SKILL.md'
  )

  assert.equal(config.detectAppFromPath(skillPath), 'gemini')
})

test('catalog includes Claude and Hermes with their official skill directories', () => {
  const config = loadConfigModule()
  const home = os.homedir()
  const catalog = new Map(config.getAppDefinitions().map((app) => [app.id, app]))

  assert.equal(catalog.get('claude').label, 'Claude')
  assert.equal(catalog.get('claude').primary, path.join(home, '.claude', 'skills'))
  assert.equal(catalog.get('hermes').label, 'Hermes')
  assert.equal(catalog.get('hermes').primary, path.join(home, '.hermes', 'skills'))
  assert.equal(catalog.get('hermes').source, 'built-in')
})

test('custom app definitions normalize home paths and join the runtime catalog', () => {
  const config = loadConfigModule()
  const customPath = path.join(os.homedir(), '.windsurf', 'skills')

  config.setCustomAppDefinitions([
    { id: 'windsurf', label: 'Windsurf', path: '~/.windsurf/skills' }
  ])

  assert.equal(config.resolveAppPath('windsurf'), customPath)
  assert.equal(config.detectAppFromPath(path.join(customPath, 'review', 'SKILL.md')), 'windsurf')
  assert.deepEqual(
    config.getAppDefinitions().find((app) => app.id === 'windsurf'),
    {
      id: 'windsurf',
      label: 'Windsurf',
      primary: customPath,
      paths: [customPath],
      source: 'custom'
    }
  )
})

test('custom app definitions reject duplicate ids, paths, and invalid identifiers', () => {
  const config = loadConfigModule()

  assert.throws(
    () => config.normalizeCustomAppDefinitions([
      { id: 'claude', label: 'Duplicate Claude', path: '~/.other/skills' }
    ]),
    /already in use/
  )
  assert.throws(
    () => config.normalizeCustomAppDefinitions([
      { id: 'my_app', label: 'Bad ID', path: '~/.other/skills' }
    ]),
    /must start with a letter/
  )
  assert.throws(
    () => config.normalizeCustomAppDefinitions([
      { id: 'another-claude', label: 'Duplicate path', path: '~/.claude/skills' }
    ]),
    /already assigned/
  )
})
