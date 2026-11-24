const fs = require('node:fs')
const Module = require('node:module')
const path = require('node:path')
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


module.exports = { compileTsModule }
