const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { compileTsModule } = require('./helpers.cjs')

test('manifest validation rejects shared sources and duplicate active destinations', () => {
  const { validateManifest } = compileTsModule(path.join(__dirname, '../src/main/core/manifest.ts'), {
    [path.resolve(__dirname, '../src/main/core/config.ts')]: { getMasterPath: () => '/unused' }
  })
  const entry = (source, links = {}) => ({ type: 'directory', path: source, links })
  assert.throws(() => validateManifest({ version: 1, skills: { first: entry('same/'), second: entry('same') } }), /same source/)
  assert.throws(() => validateManifest({ version: 1, skills: { first: entry('first/', { gemini: path.resolve('shared') }), second: entry('second/', { gemini: path.resolve('shared') }) } }), /Multiple active connections/)
  assert.throws(() => validateManifest({ version: 1, skills: { first: { ...entry('first/', { gemini: path.resolve('shared') }), sourceLinks: [path.resolve('shared')] } } }), /Multiple active connections/)
})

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
    getAppIds: () => Object.keys(configMock.APP_REGISTRY),
    resolveAppPath: (app) => configMock.APP_REGISTRY[app].primary,
    getAppSkillDirs: (app) => configMock.APP_REGISTRY[app].paths,
    getAppDiscoveryRoots: (app) => configMock.APP_REGISTRY[app].discoveryRoots || [],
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
    root,
    registry: configMock.APP_REGISTRY,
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

test('Antigravity directory aliases do not duplicate discovery or link operations', () => {
  const f = setupOperationsFixture()
  try {
    fs.mkdirSync(f.primaryGemini, { recursive: true })
    fs.mkdirSync(path.dirname(f.configGemini), { recursive: true })
    fs.symlinkSync(f.primaryGemini, f.configGemini, 'dir')
    const outside = path.join(f.primaryGemini, 'outside')
    fs.mkdirSync(outside)
    fs.writeFileSync(path.join(outside, 'SKILL.md'), '---\ndescription: Found in an aliased folder.\n---')
    assert.equal(f.operations.getSkillsData().orphanDetails.filter((skill) => skill.name === 'outside').length, 1)
    f.operations.linkSkill('planning', 'gemini')
    assert.equal(f.operations.syncAll().healthy.length, 1)
    f.operations.renameSkillOp('planning', 'renamed')
    assert.equal(fs.realpathSync(path.join(f.primaryGemini, 'planning')), fs.realpathSync(path.join(f.hub, 'renamed')))
    f.operations.deactivateSkill('renamed', 'gemini')
    assert.equal(fs.existsSync(path.join(f.primaryGemini, 'planning')), false)
    f.operations.activateSkill('renamed', 'gemini')
    f.operations.removeSkillEntirely('renamed')
    assert.ok(fs.lstatSync(f.configGemini).isSymbolicLink())
    assert.equal(fs.existsSync(path.join(f.primaryGemini, 'planning')), false)
  } finally { f.cleanup() }
})

test('batch import scans a symlinked global folder only once', () => {
  const f = setupOperationsFixture()
  try {
    fs.mkdirSync(f.primaryGemini, { recursive: true })
    fs.mkdirSync(path.dirname(f.configGemini), { recursive: true })
    fs.symlinkSync(f.primaryGemini, f.configGemini, 'dir')
    fs.writeFileSync(path.join(f.primaryGemini, 'planning.md'), 'Name collides with the hub skill.')
    assert.equal(f.operations.importAll('gemini').failures.length, 1)
  } finally { f.cleanup() }
})

test('different global copies with the same name remain visible', () => {
  const f = setupOperationsFixture()
  try {
    for (const directory of [f.primaryGemini, f.configGemini]) {
      fs.mkdirSync(path.join(directory, 'outside'), { recursive: true })
      fs.writeFileSync(path.join(directory, 'outside', 'SKILL.md'), '# Independent skill copy')
    }
    const found = f.operations.getSkillsData().orphanDetails.filter((skill) => skill.name === 'outside')
    assert.equal(found.length, 2)
    assert.notEqual(found[0].path, found[1].path)
  } finally { f.cleanup() }
})

test('plugin, built-in, linked-package, and CLI skills are discovered without changing their sources', () => {
  const f = setupOperationsFixture()
  try {
    const plugins = path.join(f.root, 'plugins'), builtin = path.join(f.root, 'builtin'), cli = path.join(f.root, 'cli')
    f.registry.gemini.discoveryRoots = [ { path: plugins, source: 'plugin' }, { path: builtin, source: 'built-in' }, { path: cli, source: 'cli' } ]
    const makeSkill = (directory) => {
      fs.mkdirSync(directory, { recursive: true })
      fs.writeFileSync(path.join(directory, 'SKILL.md'), '---\ndescription: Discovered source description.\n---')
    }
    makeSkill(path.join(plugins, 'bundle', 'skills', 'review'))
    makeSkill(path.join(plugins, 'bundle', 'skills', 'review', 'examples', 'not-another-skill'))
    makeSkill(path.join(plugins, 'root-skill'))
    fs.writeFileSync(path.join(plugins, 'root-skill', 'plugin.json'), '{}')
    makeSkill(path.join(plugins, 'root-skill', 'skills', 'bundled-skill'))
    makeSkill(path.join(builtin, 'generative-ui'))
    makeSkill(path.join(f.root, 'plugin-cache', 'skills', 'linked-skill'))
    fs.symlinkSync(path.join(f.root, 'plugin-cache'), path.join(plugins, 'linked-package'), 'dir')
    fs.symlinkSync(plugins, path.join(plugins, 'cycle'), 'dir')
    fs.mkdirSync(cli)
    fs.writeFileSync(path.join(cli, 'format.md'), '# Format source')
    const before = fs.readFileSync(path.join(f.hub, 'manifest.json'), 'utf8')
    const discovered = f.operations.getSkillsData().orphanDetails
    assert.deepEqual(discovered.map((skill) => skill.name).sort(), ['bundled-skill', 'format', 'generative-ui', 'linked-skill', 'review', 'root-skill'])
    assert.ok(discovered.every((skill) => skill.readOnly))
    assert.equal(discovered.find((skill) => skill.name === 'review').description, 'Discovered source description.')
    assert.equal(f.operations.importAll('gemini').count, 0)
    assert.equal(fs.readFileSync(path.join(f.hub, 'manifest.json'), 'utf8'), before)
    for (const skill of discovered) assert.ok(fs.existsSync(skill.path))
    assert.throws(() => f.operations.importSkill(path.join(plugins, 'bundle', 'skills', 'review')), /managed by Antigravity/)
    assert.throws(() => f.operations.importSkill(path.join(cli, 'format.md')), /managed by Antigravity/)
    assert.throws(() => f.operations.importSkill(path.join(plugins, 'linked-package', 'skills', 'linked-skill')), /managed by Antigravity/)
    assert.throws(() => f.operations.importSkill(path.join(f.root, 'plugin-cache', 'skills', 'linked-skill')), /managed by Antigravity/)
  } finally { f.cleanup() }
})

test('a legacy Gemini manifest remains usable with all Antigravity global paths', () => {
  const f = setupOperationsFixture()
  try {
    f.operations.linkSkill('planning', 'gemini')
    const additional = path.join(f.root, '.gemini', 'antigravity', 'skills')
    f.registry.gemini.paths.push(additional)
    assert.equal(f.operations.getSkillsData().skills[0].links.gemini.healthy, false)
    const result = f.operations.syncAll(true)
    assert.equal(result.failures.length, 0)
    assert.equal(result.fixed.length, 1)
    assert.equal(fs.realpathSync(path.join(additional, 'planning')), fs.realpathSync(f.masterSkill))
    assert.equal(f.operations.getSkillsData().skills[0].links.gemini.healthy, true)
    f.operations.deactivateSkill('planning', 'gemini')
    assert.ok(readManifest(f).skills.planning.inactive.gemini)
    assert.equal(fs.existsSync(path.join(additional, 'planning')), false)
  } finally { f.cleanup() }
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

test('custom app path migration recreates active links and updates the manifest', () => {
  const fixture = setupOperationsFixture()
  try {
    fixture.operations.linkSkill('planning', 'gemini')
    const oldLink = path.join(fixture.primaryGemini, 'planning')
    const nextRoot = path.join(path.dirname(fixture.primaryGemini), 'migrated-skills')
    const nextLink = path.join(nextRoot, 'planning')

    fixture.operations.migrateCustomAppPath('gemini', fixture.primaryGemini, nextRoot)

    const manifest = JSON.parse(
      fs.readFileSync(path.join(fixture.hub, 'manifest.json'), 'utf8')
    )
    assert.equal(fs.existsSync(oldLink), false)
    assert.equal(fs.realpathSync(nextLink), fs.realpathSync(fixture.masterSkill))
    assert.equal(manifest.skills.planning.links.gemini, nextLink)
  } finally {
    fixture.cleanup()
  }
})

test('custom app path migration aborts on collisions without removing old links', () => {
  const fixture = setupOperationsFixture()
  try {
    fixture.operations.linkSkill('planning', 'gemini')
    const oldLink = path.join(fixture.primaryGemini, 'planning')
    const nextRoot = path.join(path.dirname(fixture.primaryGemini), 'blocked-skills')
    fs.mkdirSync(nextRoot, { recursive: true })
    fs.writeFileSync(path.join(nextRoot, 'planning'), 'unrelated')

    assert.throws(
      () => fixture.operations.migrateCustomAppPath('gemini', fixture.primaryGemini, nextRoot),
      /already exists/
    )
    assert.equal(fs.realpathSync(oldLink), fs.realpathSync(fixture.masterSkill))
  } finally {
    fixture.cleanup()
  }
})

test('custom app path migration updates paused link destinations without activating them', () => {
  const fixture = setupOperationsFixture()
  try {
    fixture.operations.linkSkill('planning', 'gemini')
    fixture.operations.deactivateSkill('planning', 'gemini')
    const nextRoot = path.join(path.dirname(fixture.primaryGemini), 'paused-skills')

    fixture.operations.migrateCustomAppPath('gemini', fixture.primaryGemini, nextRoot)

    const manifest = JSON.parse(
      fs.readFileSync(path.join(fixture.hub, 'manifest.json'), 'utf8')
    )
    assert.equal(manifest.skills.planning.links.gemini, undefined)
    assert.equal(manifest.skills.planning.inactive.gemini, path.join(nextRoot, 'planning'))
    assert.equal(fs.existsSync(path.join(nextRoot, 'planning')), false)
  } finally {
    fixture.cleanup()
  }
})

test('managed app link counts include active and paused links for deletion guards', () => {
  const fixture = setupOperationsFixture()
  try {
    fixture.operations.linkSkill('planning', 'gemini')
    assert.equal(fixture.operations.getManagedAppLinkCount('gemini'), 1)
    fixture.operations.deactivateSkill('planning', 'gemini')
    assert.equal(fixture.operations.getManagedAppLinkCount('gemini'), 1)
  } finally {
    fixture.cleanup()
  }
})

function readManifest(fixture) {
  return JSON.parse(fs.readFileSync(path.join(fixture.hub, 'manifest.json'), 'utf8'))
}

for (const invalidName of ['../escape', '/tmp/escape', '.', '..', '__proto__', 'constructor', 'manifest.json', 'a\\b']) {
  test(`rename and alias reject unsafe name ${invalidName}`, () => {
    const f = setupOperationsFixture()
    try {
      assert.throws(() => f.operations.renameSkillOp('planning', invalidName), /plain file name/)
      assert.throws(() => f.operations.linkSkill('planning', 'gemini', invalidName), /plain file name/)
      assert.ok(fs.existsSync(f.masterSkill))
    } finally { f.cleanup() }
  })
}

test('imports reject collisions, including force=true, and preserve both copies', () => {
  const f = setupOperationsFixture()
  try {
    const incoming = path.join(path.dirname(f.hub), 'incoming', 'planning')
    fs.mkdirSync(incoming, { recursive: true })
    fs.writeFileSync(path.join(incoming, 'SKILL.md'), 'different content')
    assert.throws(() => f.operations.importSkill(incoming, true), /Both copies have been preserved/)
    assert.equal(fs.readFileSync(path.join(incoming, 'SKILL.md'), 'utf8'), 'different content')
    assert.equal(fs.readFileSync(path.join(f.masterSkill, 'SKILL.md'), 'utf8'), '# Planning\n')
  } finally { f.cleanup() }
})

test('importing the hub, its parent, or a managed source cannot remove them', () => {
  const f = setupOperationsFixture()
  try {
    for (const source of [f.hub, path.dirname(f.hub), f.masterSkill]) {
      assert.throws(() => f.operations.importSkill(source, true), /outside the shared hub/)
    }
    assert.ok(fs.existsSync(f.masterSkill))
  } finally { f.cleanup() }
})

test('a mirror collision rolls back links created earlier and preserves the conflicting file', () => {
  const f = setupOperationsFixture()
  try {
    fs.mkdirSync(f.configGemini, { recursive: true })
    fs.writeFileSync(path.join(f.configGemini, 'planning'), 'unrelated')
    assert.throws(() => f.operations.linkSkill('planning', 'gemini'), /already exists/)
    assert.equal(fs.existsSync(path.join(f.primaryGemini, 'planning')), false)
    assert.equal(fs.readFileSync(path.join(f.configGemini, 'planning'), 'utf8'), 'unrelated')
    assert.deepEqual(readManifest(f).skills.planning.links, {})
  } finally { f.cleanup() }
})

test('dangling tracked symlinks do not crash listing and can be repaired in every mirror', () => {
  const f = setupOperationsFixture()
  try {
    f.operations.linkSkill('planning', 'gemini')
    for (const dir of [f.primaryGemini, f.configGemini]) {
      const link = path.join(dir, 'planning')
      fs.unlinkSync(link)
      fs.symlinkSync(path.join(f.hub, 'missing'), link)
    }
    const before = f.operations.getSkillsData()
    assert.equal(before.skills[0].links.gemini.healthy, false)
    assert.equal(before.orphanDetails.length, 0)
    assert.equal(f.operations.syncAll(true).fixed.length, 2)
    assert.equal(f.operations.getSkillsData().skills[0].links.gemini.healthy, true)
  } finally { f.cleanup() }
})

test('missing master sources remain visible and listing never prunes the manifest', () => {
  const f = setupOperationsFixture()
  try {
    fs.rmSync(f.masterSkill, { recursive: true })
    const before = fs.readFileSync(path.join(f.hub, 'manifest.json'), 'utf8')
    const data = f.operations.getSkillsData()
    assert.equal(data.skills.length, 1)
    assert.equal(data.skills[0].sourceMissing, true)
    assert.equal(fs.readFileSync(path.join(f.hub, 'manifest.json'), 'utf8'), before)
  } finally { f.cleanup() }
})

test('corrupt manifests fail visibly without overwriting the damaged file or backup', () => {
  const f = setupOperationsFixture()
  try {
    fs.writeFileSync(path.join(f.hub, 'manifest.json'), '{ invalid')
    fs.writeFileSync(path.join(f.hub, 'manifest.json.bak'), 'last good copy')
    assert.throws(() => f.operations.initHub({ migrateLegacy: false }), /manifest has been preserved/)
    assert.equal(fs.readFileSync(path.join(f.hub, 'manifest.json'), 'utf8'), '{ invalid')
    assert.equal(fs.readFileSync(path.join(f.hub, 'manifest.json.bak'), 'utf8'), 'last good copy')
  } finally { f.cleanup() }
})

test('manifest paths cannot target files outside the hub', () => {
  const f = setupOperationsFixture()
  try {
    const manifest = readManifest(f)
    manifest.skills.planning.path = '../unrelated/'
    fs.writeFileSync(path.join(f.hub, 'manifest.json'), JSON.stringify(manifest))
    assert.throws(() => f.operations.removeSkillEntirely('planning'), /Manifest path/)
    assert.ok(fs.existsSync(f.masterSkill))
  } finally { f.cleanup() }
})

test('renaming file skills preserves their extension and active and paused aliases', () => {
  const f = setupOperationsFixture()
  try {
    const source = path.join(path.dirname(f.hub), 'notes.md')
    fs.writeFileSync(source, '# Notes')
    f.operations.importSkill(source)
    f.operations.linkSkill('notes', 'gemini', 'my-notes.md')
    f.operations.renameSkillOp('notes', 'guide')
    assert.equal(readManifest(f).skills.guide.path, 'guide.md')
    assert.equal(fs.realpathSync(path.join(f.primaryGemini, 'my-notes.md')), fs.realpathSync(path.join(f.hub, 'guide.md')))
    f.operations.deactivateSkill('guide', 'gemini')
    f.operations.renameSkillOp('guide', 'handbook')
    f.operations.activateSkill('handbook', 'gemini')
    assert.equal(fs.realpathSync(path.join(f.primaryGemini, 'my-notes.md')), fs.realpathSync(path.join(f.hub, 'handbook.md')))
  } finally { f.cleanup() }
})

test('rename rolls back removed links when its destination collides', () => {
  const f = setupOperationsFixture()
  try {
    f.operations.linkSkill('planning', 'gemini')
    fs.mkdirSync(path.join(f.hub, 'occupied'))
    assert.throws(() => f.operations.renameSkillOp('planning', 'occupied'), /already exists/)
    assert.equal(fs.realpathSync(path.join(f.primaryGemini, 'planning')), fs.realpathSync(f.masterSkill))
    assert.ok(readManifest(f).skills.planning)
  } finally { f.cleanup() }
})

test('removal retains the source for recovery and leaves an unrelated paused destination intact', () => {
  const f = setupOperationsFixture()
  try {
    f.operations.linkSkill('planning', 'gemini')
    f.operations.deactivateSkill('planning', 'gemini')
    fs.writeFileSync(path.join(f.primaryGemini, 'planning'), 'new owner')
    f.operations.removeSkillEntirely('planning')
    assert.equal(fs.readFileSync(path.join(f.primaryGemini, 'planning'), 'utf8'), 'new owner')
    assert.deepEqual(readManifest(f).skills, {})
    const trash = path.join(f.hub, '.trash', fs.readdirSync(path.join(f.hub, '.trash'))[0])
    assert.equal(fs.readFileSync(path.join(trash, 'planning', 'SKILL.md'), 'utf8'), '# Planning\n')
  } finally { f.cleanup() }
})

test('unlink clears paused metadata without removing unrelated destinations', () => {
  const f = setupOperationsFixture()
  try {
    f.operations.linkSkill('planning', 'gemini')
    f.operations.deactivateSkill('planning', 'gemini')
    fs.writeFileSync(path.join(f.primaryGemini, 'planning'), 'new owner')
    f.operations.unlinkSkill('planning', 'gemini')
    assert.equal(readManifest(f).skills.planning.inactive.gemini, undefined)
    assert.equal(fs.readFileSync(path.join(f.primaryGemini, 'planning'), 'utf8'), 'new owner')
  } finally { f.cleanup() }
})

test('hub move retargets all mirrored app links and original import locations', () => {
  const f = setupOperationsFixture()
  try {
    const source = path.join(path.dirname(f.hub), 'notes.md')
    fs.writeFileSync(source, 'notes')
    f.operations.importSkill(source)
    f.operations.linkSkill('planning', 'gemini')
    const nextHub = path.join(path.dirname(f.hub), 'next-hub')
    f.operations.moveHubDirectory(nextHub)
    for (const dir of [f.primaryGemini, f.configGemini]) {
      assert.equal(fs.realpathSync(path.join(dir, 'planning')), fs.realpathSync(path.join(nextHub, 'planning')))
    }
    assert.equal(fs.realpathSync(source), fs.realpathSync(path.join(nextHub, 'notes.md')))
    assert.equal(fs.existsSync(f.hub), false)
  } finally { f.cleanup() }
})

test('hub move refuses populated destinations and preserves source and app links', () => {
  const f = setupOperationsFixture()
  try {
    f.operations.linkSkill('planning', 'gemini')
    const nextHub = path.join(path.dirname(f.hub), 'occupied-hub')
    fs.mkdirSync(nextHub)
    fs.writeFileSync(path.join(nextHub, 'precious.txt'), 'keep')
    assert.throws(() => f.operations.moveHubDirectory(nextHub), /not empty/)
    assert.ok(fs.existsSync(f.masterSkill))
    assert.equal(fs.realpathSync(path.join(f.primaryGemini, 'planning')), fs.realpathSync(f.masterSkill))
    assert.equal(fs.readFileSync(path.join(nextHub, 'precious.txt'), 'utf8'), 'keep')
  } finally { f.cleanup() }
})

test('symlinked ancestors cannot bypass hub overlap checks', () => {
  const f = setupOperationsFixture()
  try {
    const alias = path.join(path.dirname(f.hub), 'alias')
    fs.symlinkSync(f.hub, alias)
    assert.throws(() => f.operations.importSkill(path.join(alias, 'planning'), true), /outside the shared hub/)
    assert.throws(() => f.operations.moveHubDirectory(path.join(alias, 'nested')), /cannot be moved into itself/)
    assert.ok(fs.existsSync(f.masterSkill))
  } finally { f.cleanup() }
})

test('a failed manifest commit rolls back created links', () => {
  const f = setupOperationsFixture()
  try {
    // A directory at the backup path reliably simulates a persistence failure.
    fs.mkdirSync(path.join(f.hub, 'manifest.json.bak'))
    assert.throws(() => f.operations.linkSkill('planning', 'gemini'))
    assert.equal(fs.existsSync(path.join(f.primaryGemini, 'planning')), false)
    assert.deepEqual(readManifest(f).skills.planning.links, {})
  } finally { f.cleanup() }
})

test('a failed import commit restores the source at its original location', () => {
  const f = setupOperationsFixture()
  try {
    const source = path.join(path.dirname(f.hub), 'original.md')
    fs.writeFileSync(source, 'keep me')
    fs.mkdirSync(path.join(f.hub, 'manifest.json.bak'))
    assert.throws(() => f.operations.importSkill(source))
    assert.equal(fs.lstatSync(source).isSymbolicLink(), false)
    assert.equal(fs.readFileSync(source, 'utf8'), 'keep me')
    assert.equal(fs.existsSync(path.join(f.hub, 'original.md')), false)
  } finally { f.cleanup() }
})

test('batch imports surface failures and preserve conflicting sources', () => {
  const f = setupOperationsFixture()
  try {
    const conflict = path.join(f.primaryGemini, 'planning')
    fs.mkdirSync(conflict, { recursive: true })
    fs.writeFileSync(path.join(conflict, 'SKILL.md'), 'incoming')
    fs.writeFileSync(path.join(f.primaryGemini, 'fresh.md'), 'fresh')
    const result = f.operations.importAll('gemini')
    assert.equal(result.count, 1)
    assert.equal(result.failures.length, 1)
    assert.match(result.failures[0].error, /Both copies have been preserved/)
    assert.equal(fs.readFileSync(path.join(conflict, 'SKILL.md'), 'utf8'), 'incoming')
  } finally { f.cleanup() }
})

test('batch resume reports collisions instead of claiming all links resumed', () => {
  const f = setupOperationsFixture()
  try {
    f.operations.linkSkill('planning', 'gemini')
    f.operations.deactivateSkill('planning', 'gemini')
    fs.writeFileSync(path.join(f.primaryGemini, 'planning'), 'new owner')
    const result = f.operations.setAppPaused('gemini', false)
    assert.equal(result.count, 0)
    assert.equal(result.failures.length, 1)
    assert.ok(readManifest(f).skills.planning.inactive.gemini)
  } finally { f.cleanup() }
})

test('description cache refreshes when content changes and missing mirrors affect health', () => {
  const f = setupOperationsFixture()
  try {
    f.operations.linkSkill('planning', 'gemini')
    fs.writeFileSync(path.join(f.masterSkill, 'SKILL.md'), '---\ndescription: First\n---\n')
    assert.equal(f.operations.getSkillsData().skills[0].description, 'First')
    fs.writeFileSync(path.join(f.masterSkill, 'SKILL.md'), '---\ndescription: Second description\n---\n')
    fs.unlinkSync(path.join(f.configGemini, 'planning'))
    const data = f.operations.getSkillsData()
    assert.equal(data.skills[0].description, 'Second description')
    assert.equal(data.skills[0].links.gemini.healthy, false)
  } finally { f.cleanup() }
})
