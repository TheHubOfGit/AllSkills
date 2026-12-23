/**
 * Asks before something that can't easily be undone. The Tauri app shows a system dialog, because its
 * web view has no working `window.confirm`. Always await this: a promise on its own counts as "yes".
 */
export async function confirm(message: string): Promise<boolean> {
  const ask = window.skillManager?.confirm
  return ask ? await ask(message) === true : window.confirm(message)
}
