import { defineConfig, mergeConfig } from 'vite'
import { resolve } from 'node:path'
import preview from './preview.config.mjs'

const root = resolve(import.meta.dirname, '..')

/** The same interface, with the Tauri bridge loaded first. The content security policy comes from tauri.conf.json. */
export default mergeConfig(preview, defineConfig({
  build: { outDir: resolve(root, 'out-tauri'), emptyOutDir: true, target: ['safari16', 'chrome111'] },
  plugins: [{
    name: 'tauri-bridge',
    enforce: 'pre',
    transform: (code, id) => id === resolve(root, 'src/renderer/main.tsx') ? `import ${JSON.stringify(resolve(root, 'src/tauri/bridge.ts'))}\n${code}` : undefined
  }]
}))
