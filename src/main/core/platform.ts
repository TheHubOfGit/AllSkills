import * as fs from 'fs-extra'
import * as path from 'path'

export function createSymlink(target: string, linkPath: string): void {
  const isDir = fs.statSync(target).isDirectory()

  if (process.platform === 'win32' && isDir) {
    // Use junction on Windows for directories (no admin needed)
    fs.symlinkSync(target, linkPath, 'junction')
  } else {
    fs.symlinkSync(target, linkPath)
  }
}

export function isSymlink(p: string): boolean {
  try {
    return fs.lstatSync(p).isSymbolicLink()
  } catch {
    return false
  }
}

export function resolveSymlink(p: string): string {
  return fs.realpathSync(p)
}

export function safeRemove(p: string): void {
  if (fs.lstatSync(p).isDirectory() && !isSymlink(p)) {
    fs.removeSync(p)
  } else {
    fs.unlinkSync(p)
  }
}

export function pathExists(p: string): boolean {
  try {
    fs.accessSync(p)
    return true
  } catch {
    // Check if it's a broken symlink
    try {
      fs.lstatSync(p)
      return true
    } catch {
      return false
    }
  }
}

export function isDirectory(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}

export function listDir(dirPath: string): string[] {
  try {
    return fs.readdirSync(dirPath)
  } catch {
    return []
  }
}

export function ensureDir(dirPath: string): void {
  fs.ensureDirSync(dirPath)
}

export function moveItem(src: string, dest: string): void {
  fs.moveSync(src, dest, { overwrite: false })
}

export function getBaseName(p: string): string {
  return path.basename(p)
}

export function getStem(p: string): string {
  return path.basename(p, path.extname(p))
}
