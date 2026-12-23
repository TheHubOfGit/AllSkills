const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { compileTsModule } = require('./helpers.cjs')
const { watchFolders } = compileTsModule(path.join(__dirname, '../src/main/watcher.ts'), {})
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function setup(t, folders) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'allskills-watch-')))
  let calls = 0
  let watcher
  t.after(() => { watcher?.close(); fs.rmSync(root, { recursive: true, force: true }) })
  const paths = folders.map((folder) => path.join(root, folder))
  return {
    root, paths,
    async start() { await sleep(150); watcher = watchFolders(paths, () => { calls += 1 }, { settleMs: 60, retryMs: 100 }); await sleep(150); calls = 0; return watcher },
    async calls() { await sleep(400); const seen = calls; calls = 0; return seen }
  }
}

test('nested changes are reported once per burst', async (t) => {
  const f = await setup(t, ['hub'])
  fs.mkdirSync(path.join(f.root, 'hub/a/b/c/d/e/f'), { recursive: true })
  await f.start()
  for (let index = 0; index < 20; index += 1) fs.writeFileSync(path.join(f.root, `hub/a/b/c/d/e/f/${index}.md`), 'x')
  assert.equal(await f.calls(), 1)
})

test('trash, downloads, dependencies and temporary manifests are ignored', async (t) => {
  const f = await setup(t, ['hub'])
  for (const folder of ['.trash', '.staging', 'a/node_modules', 'a/.git']) fs.mkdirSync(path.join(f.root, 'hub', folder), { recursive: true })
  await f.start()
  for (const file of ['.trash/x', '.staging/x', 'a/node_modules/x', 'a/.git/x', 'manifest.json.123.tmp', '.DS_Store']) fs.writeFileSync(path.join(f.root, 'hub', file), 'x')
  assert.equal(await f.calls(), 0)
  fs.writeFileSync(path.join(f.root, 'hub/manifest.json'), '{}')
  assert.equal(await f.calls(), 1)
})

test('folders created, replaced or added later are picked up, and closing stops everything', async (t) => {
  const f = await setup(t, ['hub', 'later'])
  fs.mkdirSync(f.paths[0])
  const watcher = await f.start()
  fs.mkdirSync(f.paths[1])
  assert.equal(await f.calls(), 1)
  fs.writeFileSync(path.join(f.paths[1], 'x.md'), 'x')
  assert.equal(await f.calls(), 1)
  fs.rmSync(f.paths[1], { recursive: true })
  await f.calls()
  fs.mkdirSync(f.paths[1])
  await f.calls()
  fs.writeFileSync(path.join(f.paths[1], 'y.md'), 'y')
  assert.equal(await f.calls(), 1)
  fs.mkdirSync(path.join(f.root, 'moved'))
  watcher.update([path.join(f.root, 'moved')])
  await f.calls()
  fs.writeFileSync(path.join(f.paths[0], 'z.md'), 'z')
  assert.equal(await f.calls(), 0)
  fs.writeFileSync(path.join(f.root, 'moved/z.md'), 'z')
  assert.equal(await f.calls(), 1)
  watcher.close()
  fs.writeFileSync(path.join(f.root, 'moved/z2.md'), 'z')
  assert.equal(await f.calls(), 0)
})

test('a linked folder is watched at its real location', async (t) => {
  const f = await setup(t, ['link'])
  fs.mkdirSync(path.join(f.root, 'real'))
  fs.symlinkSync(path.join(f.root, 'real'), f.paths[0], 'dir')
  await f.start()
  fs.writeFileSync(path.join(f.root, 'real/x.md'), 'x')
  assert.equal(await f.calls(), 1)
})
