const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { compileTsModule } = require('./helpers.cjs')

function fixture() {
  const handlers = new Map()
  const contents = { mainFrame: {} }
  const entry = path.join(__dirname, '../src/main/ipc.ts')
  const { registerIpcHandlers } = compileTsModule(entry, {
    electron: { ipcMain: { handle: (channel, listener) => handlers.set(channel, listener) } },
    [path.join(__dirname, '../src/main/core/operations.ts')]: { getSkillsData: () => ({ skills: [] }), setAppPaused: () => ({ count: 1, failures: [{ name: 'test', error: 'conflict' }] }) },
    [path.join(__dirname, '../src/main/core/config.ts')]: {},
    [path.join(__dirname, '../src/main/settings.ts')]: {},
    [path.join(__dirname, '../src/main/app-icon.ts')]: {}
  })
  registerIpcHandlers(() => ({ webContents: contents }), () => {})
  return { handlers, event: { sender: contents, senderFrame: contents.mainFrame } }
}

test('every IPC handler rejects foreign renderers and child frames', () => {
  const { handlers, event } = fixture()
  assert.ok(handlers.size > 20)
  for (const handler of handlers.values()) {
    assert.throws(() => handler({ ...event, sender: {} }), /AllSkills window/)
    assert.throws(() => handler({ ...event, senderFrame: {} }), /AllSkills window/)
  }
})
test('trusted main-frame requests receive data and batch failure details', async () => {
  const { handlers, event } = fixture()
  assert.deepEqual(await handlers.get('skills:list')(event), { ok: true, data: { skills: [] } })
  const batch = await handlers.get('skills:activateApp')(event, 'claude')
  assert.equal(batch.count, 1)
  assert.equal(batch.failures.length, 1)
})
