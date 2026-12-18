const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { compileTsModule } = require('./helpers.cjs')
const { filterSkills, filterLibrary } = compileTsModule(path.join(__dirname, '../src/renderer/lib/skill-filters.ts'), {})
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

test('a selected app determines the status and counts for skills shared between apps', () => {
  const shared = skill('shared', { claude: { healthy: true } }, ['cursor'])
  const broken = skill('broken', { claude: { healthy: true }, cursor: { healthy: false } })
  const library = (app, status) => filterLibrary([shared, broken], [], { ...options, app, status })
  assert.equal(library(null, 'healthy').counts.healthy, 0)
  assert.equal(library('claude', 'healthy').filteredSkills.length, 2)
  assert.equal(library('claude', 'broken').counts.broken, 0)
  assert.deepEqual(library('cursor', 'paused').filteredSkills, [shared])
  assert.deepEqual(library('cursor', 'broken').filteredSkills, [broken])
})

test('outside skills respect search and visibility and stay out of managed status results', () => {
  const outside = [
    { name: 'beta', app: 'claude', description: 'Review docs', path: '/skills/beta' },
    { name: 'alpha', app: 'claude', path: '/review/alpha', readOnly: true },
    { name: 'hidden', app: 'other', path: '/review/hidden' }
  ]
  const library = (patch) => filterLibrary(skills, outside, { ...options, ...patch })
  assert.equal(library({}).counts.all, 6)
  assert.equal(library({ app: 'cursor' }).filteredOrphans.length, 0)
  assert.equal(library({ status: 'broken' }).filteredOrphans.length, 0)
  assert.equal(library({ status: 'healthy' }).filteredOrphans.length, 0)
  const filtered = library({ status: 'unmanaged', query: 'review claude' })
  assert.deepEqual(filtered.filteredOrphans.map(item => item.name), ['alpha', 'beta'])
  assert.equal(filtered.filteredSkills.length, 0)
  assert.equal(library({ query: 'docs' }).counts.all, 1)
})
