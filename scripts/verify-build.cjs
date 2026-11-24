const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const output = path.join(__dirname, '..', 'out')
for (const entry of ['main/index.js', 'preload/index.js', 'renderer/index.html']) {
  assert.ok(fs.statSync(path.join(output, entry)).size > 0, `Missing build entry: ${entry}`)
}
const html = fs.readFileSync(path.join(output, 'renderer/index.html'), 'utf8')
assert.match(html, /http-equiv="Content-Security-Policy"/, 'Production security policy was not injected. Check the electron.vite.config.ts filename.')
assert.match(html.replaceAll('&#39;', "'"), /script-src 'self'/)
assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<script'), 'Security policy must appear before executable content.')
assert.doesNotMatch(html, /unsafe-eval|localhost|127\.0\.0\.1/)
assert.match(html, /src="\.\/assets\/.+\.js"/, 'Renderer assets must load from file:// in Electron.')
const scripts = fs.readdirSync(path.join(output, 'renderer/assets')).filter(name => name.endsWith('.js'))
assert.ok(scripts.length > 0)
for (const script of scripts) {
  const code = fs.readFileSync(path.join(output, 'renderer/assets', script), 'utf8')
  assert.ok(!code.includes('react.development.js'), 'Development React was included in production.')
}
console.log('Build verified: main, preload, relative renderer assets, and production security policy.')
