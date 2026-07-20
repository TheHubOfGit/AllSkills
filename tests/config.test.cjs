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

test('gemini scans legacy and config skill directories while linking to the primary path', () => {
  const config = loadConfigModule()
  const home = os.homedir()

  assert.deepEqual(config.getAppSkillDirs('gemini'), [
    path.join(home, '.gemini', 'skills'),
    path.join(home, '.gemini', 'config', 'skills')
  ])
  assert.equal(config.resolveAppPath('gemini'), path.join(home, '.gemini', 'skills'))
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
