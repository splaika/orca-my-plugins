// Reads the health dashboard from the Vault on this PC and tells open panels when it changes.
// Nothing leaves the machine: the file is read locally and handed only to this plugin's panel.
import { readFile, stat } from 'node:fs/promises'
import { watchFile, unwatchFile } from 'node:fs'
import type { OrcaWorkerApi } from 'orca/worker'
import type { DashboardFile } from './protocol'

export const DASHBOARD_PATH =
  `${process.env.USERPROFILE ?? process.env.HOME ?? ''}/Obsidian Vault desktop/00_HOME/_health/dashboard.html`

export async function readDashboard(path: string): Promise<DashboardFile> {
  try {
    const [html, info] = await Promise.all([readFile(path, 'utf8'), stat(path)])
    return { html, mtimeMs: info.mtimeMs, path }
  } catch (error) {
    return { html: null, mtimeMs: null, path, error: (error as Error).message }
  }
}

export async function statDashboard(path: string): Promise<{ mtimeMs: number | null }> {
  try {
    return { mtimeMs: (await stat(path)).mtimeMs }
  } catch {
    return { mtimeMs: null }
  }
}

let watchedPath: string | null = null

export default function activate(orca: OrcaWorkerApi): void {
  const path = DASHBOARD_PATH
  orca.panels.handle('dashboard.get', () => readDashboard(path))
  orca.panels.handle('dashboard.stat', () => statDashboard(path))

  // watchFile polls the file's stat; it survives Vital replacing the file, unlike fs.watch.
  watchedPath = path
  watchFile(path, { interval: 15000, persistent: false }, (curr, prev) => {
    if (curr.mtimeMs !== prev.mtimeMs) {
      orca.panels.post('dashboard.changed', { mtimeMs: curr.mtimeMs || null })
    }
  })
}

export function deactivate(): void {
  if (watchedPath) unwatchFile(watchedPath)
  watchedPath = null
}
