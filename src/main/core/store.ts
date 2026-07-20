import ElectronStoreModule from 'electron-store'

type ElectronStoreConstructor = typeof ElectronStoreModule

export const ElectronStore = (
  typeof ElectronStoreModule === 'function'
    ? ElectronStoreModule
    : (ElectronStoreModule as unknown as { default?: ElectronStoreConstructor }).default
) as ElectronStoreConstructor
