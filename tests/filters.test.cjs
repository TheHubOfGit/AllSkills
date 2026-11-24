const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { compileTsModule } = require('./helpers.cjs')
const { filterSkills } = compileTsModule(path.join(__dirname, '../src/renderer/lib/skill-filters.ts'), {})
const skill = (name, links = {}, inactive = [], sourceMissing = false) => ({ name, links, inactive, sourceMissing, description: 'Review source code', path: name + '/' })
const skills = [skill('skill10', { claude: { healthy: true } }, ['cursor']), skill('skill2', { cursor: { healthy: false } }), skill('alone'), skill('missing', {}, [], true)]
const options = { query: '', app: null, status: 'all', visibleApps: new Set(['claude', 'cursor']), labels: { claude: 'Claude Code' }, sort: 'name' }
const names = (patch) => filterSkills(skills, { ...options, ...patch }).map((skill) => skill.name)

test('search matches multiple terms across skill description and app display names', () => {
  assert.deepEqual(names({ query: 'claude review' }), ['skill10'])
})
test('name sorting is natural and reversible', () => {
  assert.deepEqual(names({}), ['alone', 'missing', 'skill2', 'skill10'])
  assert.deepEqual(names({ sort: 'name-desc' }), ['skill10', 'skill2', 'missing', 'alone'])
})
test('hidden app links do not leak into health filters or app searches', () => {
  assert.deepEqual(names({ status: 'broken', visibleApps: new Set(['claude']) }), [])
  assert.deepEqual(names({ query: 'cursor', visibleApps: new Set(['claude']) }), [])
})
test('paused, missing, and unmanaged statuses select distinct workflows', () => {
  assert.deepEqual(names({ status: 'paused' }), ['skill10'])
  assert.deepEqual(names({ status: 'missing' }), ['missing'])
  assert.deepEqual(names({ status: 'unmanaged' }), [])
})
test('attention sorting prioritizes missing sources and broken links', () => {
  assert.deepEqual(names({ sort: 'attention' }), ['missing', 'skill2', 'skill10', 'alone'])
})
