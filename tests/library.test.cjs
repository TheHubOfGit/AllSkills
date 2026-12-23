const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { compileTsModule } = require('./helpers.cjs')

const core = (name) => path.join(__dirname, '..', 'src', 'main', 'core', `${name}.ts`)
const read = (file) => fs.readFileSync(file, 'utf8')
const markdown = (name, body = 'Do the thing.') => `---\nname: ${name}\ndescription: Use ${name} for tests.\n---\n${body}\n`

function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'allskills-lib-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const hub = path.join(root, 'hub')
  const apps = { claude: [path.join(root, '.claude/skills')], codex: [path.join(root, '.codex/skills')], gemini: [path.join(root, '.gemini/config/skills'), path.join(root, '.gemini/skills')] }
  const plugins = path.join(root, 'plugins')
  for (const dir of [hub, plugins, ...Object.values(apps).flat()]) fs.mkdirSync(dir, { recursive: true })
  const config = {
    DEFAULT_HUB: hub, LEGACY_HUB: path.join(root, '.agents/skills'), getMasterPath: () => hub,
    getAppIds: () => Object.keys(apps), getAppSkillDirs: (app) => apps[app], resolveAppPath: (app) => apps[app][0],
    getAppDiscoveryRoots: (app) => app === 'claude' ? [{ path: plugins, source: 'plugin' }] : [],
    getAppLinkPaths: (app, name) => apps[app].map((dir) => path.join(dir, name)), detectAppFromPath: () => null
  }
  const cache = new Map()
  const load = (name) => compileTsModule(core(name), { [core('config')]: config }, cache)
  const write = (dir, name, content = markdown(name)) => {
    const folder = path.join(dir, name)
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(path.join(folder, 'SKILL.md'), content)
    return folder
  }
  const manifestFile = path.join(hub, 'manifest.json')
  const manifest = () => JSON.parse(read(manifestFile))
  fs.writeFileSync(manifestFile, JSON.stringify({ version: 1, skills: {} }))
  const addSkill = (name, extra = {}) => {
    write(hub, name)
    const data = manifest()
    data.skills[name] = { type: 'directory', path: `${name}/`, links: {}, ...extra }
    fs.writeFileSync(manifestFile, JSON.stringify(data))
  }
  const linked = (app, name) => apps[app].every((dir) => { try { return fs.realpathSync(path.join(dir, name)) === path.join(hub, name) } catch { return false } })
  return { root, hub, apps, plugins, load, write, manifest, manifestFile, addSkill, linked, ops: load('operations'), trash: load('trash'), library: load('library'), duplicates: load('duplicates'), github: load('github') }
}

/* Health */

test('metadata handles multi-line descriptions and reports format problems', () => {
  const { parseSkillMarkdown } = compileTsModule(core('metadata'), {})
  const codes = (text) => parseSkillMarkdown(text).issues.map((issue) => issue.code)
  assert.equal(parseSkillMarkdown('---\nname: a\ndescription: first line\n  second line\n---\n').description, 'first line second line')
  assert.deepEqual(codes(markdown('good-name')), [])
  assert.deepEqual(codes('# Title\n\nText'), ['frontmatter-missing'])
  assert.deepEqual(codes('---\nname: a\n'), ['frontmatter-invalid'])
  assert.deepEqual(codes('---\n---\n'), ['name-missing', 'description-missing'])
  assert.deepEqual(codes(`---\nname: Bad Name\ndescription: ${'x'.repeat(1025)}\n---\n`), ['name-format', 'description-long'])
  assert.deepEqual(codes(markdown('long', 'x\n'.repeat(600))), ['long'])
  const loose = parseSkillMarkdown('---\nname: loose\ndescription: Use when: the user asks\n---\n')
  assert.equal(loose.description, 'Use when: the user asks')
  assert.deepEqual(loose.issues.map((issue) => issue.code), ['frontmatter-invalid'])
})

test('references skip URLs, anchors, placeholders, parent folders and code blocks', () => {
  const { findReferences } = compileTsModule(core('metadata'), {})
  assert.deepEqual(findReferences('[a](docs/a.md#top) [b](https://x.y/z) [c](#here) [d](../other.md) [e](<my file.md>) [f](references/<name>.md) [title](URL)\n```\n[g](g.md)\n```\nRun `scripts/run.py` or `scripts/`'),
    ['docs/a.md', 'my file.md', 'scripts/run.py'])
})

test('skills report missing references and mismatched names', (t) => {
  const f = fixture(t)
  f.addSkill('demo')
  fs.writeFileSync(path.join(f.hub, 'demo/SKILL.md'), markdown('other', 'See [guide](guide.md).'))
  const issues = () => f.ops.getSkillsData().skills[0].issues.map((issue) => issue.code)
  assert.deepEqual(issues(), ['name-mismatch', 'reference-missing'])
  fs.writeFileSync(path.join(f.hub, 'demo/guide.md'), 'x')
  assert.deepEqual(issues(), ['name-mismatch'])
})

/* Trash */

test('a removed skill returns with its links, tags and ID', (t) => {
  const f = fixture(t)
  f.addSkill('demo', { id: 'stable', tags: ['writing'] })
  f.ops.linkSkill('demo', 'gemini')
  const id = f.ops.removeSkillEntirely('demo')
  assert.ok(!fs.existsSync(path.join(f.apps.gemini[0], 'demo')))
  const [item] = f.trash.listTrash()
  assert.deepEqual([item.id, item.name, item.kind, item.apps, item.recoverable, item.nameTaken], [id, 'demo', 'skill', ['gemini'], true, false])
  assert.deepEqual(f.trash.restoreTrash(id), { name: 'demo', paused: [] })
  assert.ok(f.linked('gemini', 'demo'))
  assert.equal(f.manifest().skills.demo.id, 'stable')
  assert.deepEqual(f.manifest().skills.demo.tags, ['writing'])
  assert.equal(f.trash.countTrash(), 0)
})

test('restoring pauses occupied links and needs a new name when taken', (t) => {
  const f = fixture(t)
  f.addSkill('demo')
  f.ops.linkSkill('demo', 'claude')
  const id = f.ops.removeSkillEntirely('demo')
  f.write(f.apps.claude[0], 'demo', 'someone else')
  f.addSkill('demo')
  assert.equal(f.trash.listTrash()[0].nameTaken, true)
  assert.throws(() => f.trash.restoreTrash(id), /already exists/)
  assert.deepEqual(f.trash.restoreTrash(id, 'demo-old'), { name: 'demo-old', paused: ['claude'] })
  assert.ok(f.manifest().skills['demo-old'].inactive.claude)
  assert.equal(read(path.join(f.apps.claude[0], 'demo/SKILL.md')), 'someone else')
})

test('removing a skill with a missing source keeps a record', (t) => {
  const f = fixture(t)
  f.addSkill('gone')
  fs.rmSync(path.join(f.hub, 'gone'), { recursive: true })
  const id = f.ops.removeSkillEntirely('gone')
  assert.equal(f.trash.listTrash()[0].recoverable, false)
  assert.throws(() => f.trash.restoreTrash(id), /already missing/)
})

test('a failed removal leaves the skill in place and no trash behind', (t) => {
  const f = fixture(t)
  f.addSkill('demo')
  const { FileTransaction } = f.load('safety')
  const transaction = new FileTransaction()
  assert.throws(() => transaction.run(() => {
    f.trash.moveToTrash(transaction, { name: 'demo', entry: f.manifest().skills.demo }, path.join(f.hub, 'demo'))
    throw new Error('disk full')
  }), /disk full/)
  assert.ok(fs.existsSync(path.join(f.hub, 'demo/SKILL.md')))
  assert.equal(f.trash.countTrash(), 0)
})

test('trash deletion rejects unsafe IDs, and expiry is opt-in', (t) => {
  const f = fixture(t)
  f.addSkill('demo')
  f.ops.removeSkillEntirely('demo')
  for (const id of ['..', '../..', '', null]) assert.throws(() => f.trash.deleteTrash([id]), /Unknown trash item/)
  const later = Date.now() + 31 * 86400000
  assert.equal(f.trash.expireTrash(0, later), 0)
  assert.equal(f.trash.expireTrash(90, later), 0)
  assert.equal(f.trash.expireTrash(30, later), 1)
})

/* Files */

test('editing keeps the previous version and refuses stale saves', (t) => {
  const f = fixture(t)
  f.addSkill('demo')
  f.library.updateTags(['demo'], ['x'], [])
  const file = path.join(f.hub, 'demo/SKILL.md')
  const before = read(file)
  const { markdown: opened } = f.library.getSkillFiles('demo')
  f.library.saveSkillMarkdown('demo', 'new text', opened.hash)
  assert.equal(read(file), 'new text')
  assert.throws(() => f.library.saveSkillMarkdown('demo', 'stale', opened.hash), /changed on disk/)
  assert.equal(read(file), 'new text')
  const [version] = f.trash.listTrash()
  assert.deepEqual([version.kind, version.versionOf], ['version', 'demo'])
  f.trash.restoreTrash(version.id)
  assert.equal(read(file), before)
  assert.deepEqual(f.trash.listTrash().map((item) => item.kind), ['version'])
  assert.deepEqual(fs.readdirSync(path.join(f.hub, 'demo')), ['SKILL.md'])
})

test('file reads stay inside the skill', (t) => {
  const f = fixture(t)
  f.addSkill('demo')
  fs.writeFileSync(path.join(f.root, 'secret'), 'secret')
  fs.symlinkSync(path.join(f.root, 'secret'), path.join(f.hub, 'demo/link.md'))
  for (const file of ['../manifest.json', '/etc/hosts', 'link.md', '']) assert.throws(() => f.library.readSkillFile('demo', file), /this skill/)
  assert.throws(() => f.library.readSkillFile('../demo', 'SKILL.md'), /not found/)
})

test('folder hashes match Git', (t) => {
  const f = fixture(t)
  const folder = path.join(f.root, 'repo')
  for (const [name, text] of [['a.txt', 'a'], ['a/b.txt', 'b'], ['a-b/c.txt', 'c'], ['run.sh', '#!/bin/sh'], ['é.md', 'é']]) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true })
    fs.writeFileSync(path.join(folder, name), text)
  }
  fs.chmodSync(path.join(folder, 'run.sh'), 0o755)
  const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd: folder }).toString().trim()
  git('init', '-q'); git('add', '-A')
  assert.equal(f.load('content').gitTreeHash(folder), git('write-tree'))
})

/* Tags and profiles */

test('profiles switch, detect changes, survive renames and switch back', (t) => {
  const f = fixture(t)
  for (const name of ['one', 'two', 'three']) f.addSkill(name)
  f.ops.linkSkill('one', 'claude'); f.ops.linkSkill('one', 'gemini'); f.ops.linkSkill('two', 'claude'); f.ops.linkSkill('two', 'codex')
  const first = f.library.saveProfile({ name: 'First', apps: ['claude', 'gemini'] })
  assert.equal(f.library.getLibraryState().activeProfile, first)
  f.library.updateTags(['three'], ['Write Up'], [])
  const second = f.library.saveProfile({ name: 'Second', apps: ['claude'], tag: 'write-up' })
  assert.deepEqual(f.library.planProfile(second), { activate: [{ skill: 'three', app: 'claude' }], pause: [{ skill: 'one', app: 'claude' }, { skill: 'two', app: 'claude' }], blocked: [] })
  f.library.applyProfile(second)
  assert.ok(f.linked('claude', 'three') && !f.linked('claude', 'one'))
  assert.ok(f.linked('gemini', 'one') && f.linked('codex', 'two'), 'apps outside the profile are untouched')
  f.ops.renameSkillOp('one', 'uno')
  f.library.applyProfile(first)
  // Renaming keeps the name each app already uses for the link.
  for (const dir of [f.apps.claude[0], f.apps.gemini[0]]) assert.equal(fs.realpathSync(path.join(dir, 'one')), path.join(f.hub, 'uno'))
  assert.equal(f.library.getLibraryState().modified, false)
  f.ops.deactivateSkill('two', 'claude')
  assert.equal(f.library.getLibraryState().modified, true)
  f.library.applyProfile(second)
  f.library.switchBack()
  const state = f.library.getLibraryState()
  assert.equal(state.activeProfile, first)
  assert.ok(f.manifest().skills.two.inactive.claude, 'switching back restores the exact earlier setup')
})

test('always-on skills stay linked, and pausing everything can be undone', (t) => {
  const f = fixture(t)
  f.addSkill('keep', { tags: ['always-on'] }); f.addSkill('other')
  f.ops.linkSkill('keep', 'claude'); f.ops.linkSkill('other', 'claude')
  const id = f.library.saveProfile({ name: 'Empty', apps: ['claude'], tag: 'unused' })
  f.library.applyProfile(id)
  assert.ok(f.linked('claude', 'keep') && !f.linked('claude', 'other'))
  f.library.pauseEverything()
  assert.ok(!f.linked('claude', 'keep'))
  f.library.switchBack()
  assert.ok(f.linked('claude', 'keep'))
})

test('a profile reports occupied locations and leaves them alone', (t) => {
  const f = fixture(t)
  f.addSkill('one', { tags: ['x'] }); f.addSkill('two', { tags: ['x'] })
  f.write(f.apps.claude[0], 'one', 'mine')
  const id = f.library.saveProfile({ name: 'X', apps: ['claude'], tag: 'x' })
  const plan = f.library.applyProfile(id)
  assert.deepEqual([plan.activate.length, plan.blocked.length], [1, 1])
  assert.equal(read(path.join(f.apps.claude[0], 'one/SKILL.md')), 'mine')
})

test('a failed switch rolls every link back', (t) => {
  const f = fixture(t)
  f.addSkill('one'); f.addSkill('two', { tags: ['x'] })
  f.ops.linkSkill('one', 'claude')
  const id = f.library.saveProfile({ name: 'X', apps: ['claude'], tag: 'x' })
  const before = read(f.manifestFile)
  fs.rmSync(f.manifestFile + '.bak'); fs.mkdirSync(f.manifestFile + '.bak')
  assert.throws(() => f.library.applyProfile(id))
  assert.ok(f.linked('claude', 'one') && !f.linked('claude', 'two'))
  assert.equal(read(f.manifestFile), before)
})

/* Duplicates */

test('identical copies combine into the hub and stay in every app', async (t) => {
  const f = fixture(t)
  for (const dir of [f.apps.claude[0], f.apps.codex[0], ...f.apps.gemini, f.plugins]) f.write(dir, 'dup')
  f.write(f.apps.claude[0], 'single')
  const groups = await f.duplicates.findDuplicates()
  assert.equal(groups.length, 1)
  assert.deepEqual([groups[0].identical, groups[0].redundant, groups[0].copies.length], [true, 3, 5])
  assert.deepEqual(f.duplicates.mergeIdentical(['dup']), { count: 1, failures: [] })
  for (const app of Object.keys(f.apps)) assert.ok(f.linked(app, 'dup'), app)
  assert.ok(!fs.lstatSync(path.join(f.plugins, 'dup')).isSymbolicLink(), 'plugin copies are untouched')
  assert.equal(f.trash.listTrash().filter((item) => item.kind === 'duplicate').length, 3)
  assert.equal(f.ops.getSkillsData().healthy, 3)
  assert.equal((await f.duplicates.findDuplicates()).length, 0)
})

test('different copies need an explicit choice, and the replaced hub version is recoverable', async (t) => {
  const f = fixture(t)
  f.addSkill('dup', { tags: ['kept'] })
  f.ops.linkSkill('dup', 'codex')
  const other = f.write(f.apps.claude[0], 'dup', markdown('dup', 'Newer.'))
  const [group] = await f.duplicates.findDuplicates()
  assert.equal(group.identical, false)
  assert.throws(() => f.duplicates.mergeDuplicates('dup', other), /different/)
  assert.ok(!fs.lstatSync(other).isSymbolicLink())
  assert.equal(f.duplicates.compareCopies('dup', path.join(f.hub, 'dup'), other)[0].path, 'SKILL.md')
  assert.throws(() => f.duplicates.compareCopies('dup', '/etc', other), /Scan again/)
  f.duplicates.mergeDuplicates('dup', other, true)
  assert.match(read(path.join(f.hub, 'dup/SKILL.md')), /Newer/)
  assert.ok(f.linked('claude', 'dup') && f.linked('codex', 'dup'))
  assert.deepEqual(f.manifest().skills.dup.tags, ['kept'])
  f.trash.restoreTrash(f.trash.listTrash()[0].id)
  assert.match(read(path.join(f.hub, 'dup/SKILL.md')), /Do the thing/)
})

test('a real folder in place of a managed link is found and can be combined', async (t) => {
  const f = fixture(t)
  f.addSkill('dup')
  f.ops.linkSkill('dup', 'claude')
  const link = path.join(f.apps.claude[0], 'dup')
  fs.unlinkSync(link)
  f.write(f.apps.claude[0], 'dup', markdown('dup', 'Reinstalled.'))
  const [group] = await f.duplicates.findDuplicates()
  assert.deepEqual([group.identical, group.redundant], [false, 1])
  f.duplicates.mergeDuplicates('dup', path.join(f.hub, 'dup'), true)
  assert.ok(f.linked('claude', 'dup'))
  assert.equal(f.ops.getSkillsData().broken, 0)
})

test('a blocked merge changes nothing', async (t) => {
  const f = fixture(t)
  f.write(f.apps.claude[0], 'dup'); f.write(f.apps.gemini[0], 'dup')
  const elsewhere = f.write(f.root, 'elsewhere')
  fs.symlinkSync(elsewhere, path.join(f.apps.gemini[1], 'dup'))
  const result = f.duplicates.mergeIdentical(['dup'])
  assert.equal(result.count, 0)
  assert.match(result.failures[0].error, /links somewhere else/)
  assert.ok(fs.lstatSync(path.join(f.apps.claude[0], 'dup')).isDirectory())
  assert.ok(fs.lstatSync(path.join(f.apps.gemini[0], 'dup')).isDirectory())
  assert.ok(!fs.existsSync(path.join(f.hub, 'dup')))
  assert.equal(f.trash.countTrash(), 0)
})

/* GitHub */

function fakeGitHub(t, f) {
  const { gitBlobHash } = f.load('content')
  const remote = { files: {}, corrupt: false }
  const dir = fs.mkdtempSync(path.join(f.root, 'git-'))
  const git = (...args) => execFileSync('git', args, { cwd: dir }).toString()
  git('init', '-q')
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  const commit = 'c'.repeat(40)
  globalThis.fetch = async (url) => {
    const json = (value) => new Response(JSON.stringify(value))
    const { hostname, pathname } = new URL(url)
    if (hostname === 'raw.githubusercontent.com') {
      const file = decodeURIComponent(pathname.split('/').slice(4).join('/'))
      return new Response(remote.corrupt ? 'tampered' : remote.files[file])
    }
    for (const name of fs.readdirSync(dir)) if (name !== '.git') fs.rmSync(path.join(dir, name), { recursive: true })
    for (const [name, text] of Object.entries(remote.files)) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text) }
    git('add', '-A')
    const root = git('write-tree').trim()
    if (pathname.includes('/commits/')) return json({ sha: commit, commit: { tree: { sha: root } } })
    const entries = git('ls-tree', '-r', '-t', '-l', root).trim().split('\n').map((line) => {
      const [meta, name] = line.split('\t'); const [mode, type, sha, size] = meta.split(/\s+/)
      return { mode, type, sha, path: name, size: Number(size) || undefined }
    })
    return json({ tree: [...entries, ...(remote.extra || [])], truncated: false })
  }
  assert.ok(gitBlobHash)
  return { remote, commit }
}

test('GitHub links are parsed strictly', (t) => {
  const { parseGitHubSource } = fixture(t).github
  assert.deepEqual(parseGitHubSource('owner/repo'), { repo: 'owner/repo', ref: '', path: '' })
  assert.deepEqual(parseGitHubSource('https://github.com/owner/repo.git'), { repo: 'owner/repo', ref: '', path: '' })
  assert.deepEqual(parseGitHubSource('https://github.com/o/r/tree/main/skills/demo/'), { repo: 'o/r', ref: 'main', path: 'skills/demo' })
  assert.deepEqual(parseGitHubSource('https://github.com/o/r/blob/main/skills/demo/SKILL.md'), { repo: 'o/r', ref: 'main', path: 'skills/demo' })
  for (const bad of ['https://evil.example/github.com/o/r', 'https://github.com.evil.example/o/r', 'nope', '', 'https://github.com/o']) assert.throws(() => parseGitHubSource(bad), /GitHub link/)
})

test('skills install from GitHub, then update without losing local edits', async (t) => {
  const f = fixture(t)
  const { remote } = fakeGitHub(t, f)
  remote.files = { 'README.md': 'hi', 'skills/demo/SKILL.md': markdown('demo'), 'skills/demo/scripts/run.sh': 'echo hi' }
  const listing = await f.github.listRemoteSkills('o/r')
  assert.deepEqual(listing.skills.map(({ name, files, scripts, problem }) => [name, files, scripts, problem]), [['demo', 2, 1, null]])
  const stage = await f.github.stageSkills('o/r', listing.commit, ['skills/demo'])
  assert.ok(!fs.existsSync(path.join(f.hub, 'demo')), 'nothing is installed before review')
  assert.deepEqual(f.github.installStaged(stage.token, ['claude']), { installed: ['demo'], failures: [] })
  assert.ok(f.linked('claude', 'demo'))
  assert.deepEqual(fs.readdirSync(path.join(f.hub, '.staging')), [])

  remote.files['README.md'] = 'unrelated'
  assert.deepEqual((await f.github.checkForUpdates()).map(({ state, edited }) => [state, edited]), [['current', false]])
  remote.files['skills/demo/SKILL.md'] = markdown('demo', 'Version two.')
  fs.writeFileSync(path.join(f.hub, 'demo/notes.md'), 'my notes')
  assert.deepEqual((await f.github.checkForUpdates()).map(({ state, edited }) => [state, edited]), [['available', true]])
  let update = await f.github.stageUpdate('demo')
  assert.equal(update.edited, true)
  assert.deepEqual(update.changes.map(({ path: file, change }) => [file, change]), [['notes.md', 'removed'], ['SKILL.md', 'changed']].sort())
  f.github.finishUpdate(update.token, 'skip')
  assert.equal((await f.github.checkForUpdates())[0].state, 'current')
  update = await f.github.stageUpdate('demo')
  assert.deepEqual(f.github.finishUpdate(update.token, 'both'), { kept: 'demo-local' })
  assert.match(read(path.join(f.hub, 'demo/SKILL.md')), /Version two/)
  assert.equal(read(path.join(f.hub, 'demo-local/notes.md')), 'my notes')
  assert.deepEqual((await f.github.checkForUpdates()).map(({ state, edited }) => [state, edited]), [['current', false]])

  remote.files['skills/demo/SKILL.md'] = markdown('demo', 'Version three.')
  f.github.finishUpdate((await f.github.stageUpdate('demo')).token, 'replace')
  assert.ok(f.linked('claude', 'demo'))
  const version = f.trash.listTrash().find((item) => item.kind === 'version')
  f.trash.restoreTrash(version.id)
  assert.match(read(path.join(f.hub, 'demo/SKILL.md')), /Version two/)
  assert.equal((await f.github.checkForUpdates())[0].state, 'available', 'restoring an old version makes the update available again')
})

test('tampered, linked and unsafe downloads are refused and cleaned up', async (t) => {
  const f = fixture(t)
  const { remote, commit } = fakeGitHub(t, f)
  remote.files = { 'demo/SKILL.md': markdown('demo') }
  remote.corrupt = true
  await assert.rejects(f.github.stageSkills('o/r', commit, ['demo']), /didn't download correctly/)
  assert.deepEqual(fs.readdirSync(path.join(f.hub, '.staging')), [])
  remote.corrupt = false
  for (const extra of [{ path: 'demo/link', mode: '120000', type: 'blob', sha: 'x' }, { path: 'demo/../../escape', mode: '100644', type: 'blob', sha: 'x' }, { path: 'demo/skill.MD', mode: '100644', type: 'blob', sha: 'x' }]) {
    remote.extra = [extra]
    assert.ok((await f.github.listRemoteSkills('o/r')).skills[0].problem, extra.path)
    await assert.rejects(f.github.stageSkills('o/r', commit, ['demo']), /can't be installed/)
  }
})
