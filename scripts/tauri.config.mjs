import { defineConfig, mergeConfig, normalizePath } from 'vite'
import { resolve } from 'node:path'
import preview from './preview.config.mjs'

const root = resolve(import.meta.dirname, '..')
// Vite names files with forward slashes on every system.
const file = (path) => normalizePath(resolve(root, path))
let connected = false

/** The same interface, with the Tauri bridge loaded first. The content security policy comes from tauri.conf.json. */
export default mergeConfig(preview, defineConfig({
  build: { outDir: resolve(root, 'out-tauri'), emptyOutDir: true, target: ['safari16', 'chrome111'] },
  plugins: [{
    name: 'tauri-bridge',
    enforce: 'pre',
    transform(code, id) {
      if (id !== file('src/renderer/main.tsx')) return
      connected = true
      return `import ${JSON.stringify(file('src/tauri/bridge.ts'))}\n${code}`
    },
    // Without the bridge the app would open with sample data and look as if it worked.
    generateBundle() { if (!connected) this.error('The Tauri bridge was not added to the interface.') }
  }]
}))
