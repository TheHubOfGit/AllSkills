const assert = require('node:assert/strict')
const fs = require('node:fs')
const Module = require('node:module')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

function compileTsModule(filePath, mocks, cache = new Map()) {
  const resolvedPath = path.resolve(filePath)
  if (cache.has(resolvedPath)) return cache.get(resolvedPath).exports

  const source = fs.readFileSync(resolvedPath, 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    },
    fileName: resolvedPath
  })

  const mod = new Module(resolvedPath, module)
  cache.set(resolvedPath, mod)
  mod.filename = resolvedPath
  mod.paths = Module._nodeModulePaths(path.dirname(resolvedPath))

  const originalRequire = mod.require.bind(mod)
  mod.require = (request) => {
    const parentDir = path.dirname(resolvedPath)
    const mockKey = request.startsWith('.')
      ? path.resolve(parentDir, `${request}.ts`)
      : request

    if (mocks[mockKey]) return mocks[mockKey]

    if (request.startsWith('.')) {
      return compileTsModule(path.resolve(parentDir, `${request}.ts`), mocks, cache)
    }

    return originalRequire(request)
  }

  mod._compile(outputText, resolvedPath)
  return mod.exports
}

function setupOperationsFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'allskills-ops-'))
  const hub = path.join(root, 'hub')
  const masterSkill = path.join(hub, 'planning')
  const primaryGemini = path.join(root, '.gemini', 'skills')
  const configGemini = path.join(root, '.gemini', 'config', 'skills')

  fs.mkdirSync(masterSkill, { recursive: true })
  fs.writeFileSync(path.join(masterSkill, 'SKILL.md'), '# Planning\n')
  fs.writeFileSync(
    path.join(hub, 'manifest.json'),
    JSON.stringify(
      {
        version: 1,
        skills: {
          planning: {
            type: 'directory',
            path: 'planning/',
            links: {}
          }
        }
      },
      null,
      2
    )
  )

  const configMock = {
    APP_REGISTRY: {
      gemini: {
        primary: primaryGemini,
        paths: [primaryGemini, configGemini]
      }
    },
    DEFAULT_HUB: hub,
    LEGACY_HUB: path.join(root, 'legacy'),
    getMasterPath: () => hub,
    resolveAppPath: (app) => configMock.APP_REGISTRY[app].primary,
    getAppSkillDirs: (app) => configMock.APP_REGISTRY[app].paths,
    getAppLinkPaths: (app, linkName) =>
      configMock.APP_REGISTRY[app].paths.map((dir) => path.join(dir, linkName)),
    detectAppFromPath: () => null
  }

  const configPath = path.join(__dirname, '..', 'src', 'main', 'core', 'config.ts')
  const operationsPath = path.join(__dirname, '..', 'src', 'main', 'core', 'operations.ts')
  const operations = compileTsModule(operationsPath, {
    [path.resolve(configPath)]: configMock
  })

  return {
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
    configGemini,
    hub,
    masterSkill,
    operations,
    primaryGemini
  }
}

test('linkSkill mirrors gemini links into both gemini skill directories', () => {
  const fixture = setupOperationsFixture()
  try {
    const linkPath = fixture.operations.linkSkill('planning', 'gemini')
    const primaryLink = path.join(fixture.primaryGemini, 'planning')
    const configLink = path.join(fixture.configGemini, 'planning')
    const masterRealPath = fs.realpathSync(fixture.masterSkill)
    const manifest = JSON.parse(
      fs.readFileSync(path.join(fixture.hub, 'manifest.json'), 'utf8')
    )

    assert.equal(linkPath, primaryLink)
    assert.equal(fs.realpathSync(primaryLink), masterRealPath)
    assert.equal(fs.realpathSync(configLink), masterRealPath)
    assert.equal(manifest.skills.planning.links.gemini, primaryLink)
  } finally {
    fixture.cleanup()
  }
})

test('unlinkSkill removes all mirrored gemini links', () => {
  const fixture = setupOperationsFixture()
  try {
    fixture.operations.linkSkill('planning', 'gemini')
    assert.equal(fs.existsSync(path.join(fixture.primaryGemini, 'planning')), true)
    assert.equal(fs.existsSync(path.join(fixture.configGemini, 'planning')), true)

    fixture.operations.unlinkSkill('planning', 'gemini')

    assert.equal(fs.existsSync(path.join(fixture.primaryGemini, 'planning')), false)
    assert.equal(fs.existsSync(path.join(fixture.configGemini, 'planning')), false)
  } finally {
    fixture.cleanup()
  }
})
