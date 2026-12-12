// The panel <-> worker contract. panel/index.html calls these by name; src/worker.ts answers.
export {}

export interface DashboardFile {
  /** The file's HTML, or null when it could not be read. */
  html: string | null
  /** Last-modified time in ms since epoch, or null when missing. */
  mtimeMs: number | null
  path: string
  error?: string
}

declare module 'orca' {
  interface PluginRequests {
    /** Reads dashboard.html now. */
    'dashboard.get': { output: DashboardFile }
    /** Last-modified time only, for a cheap "has it changed?" check. */
    'dashboard.stat': { output: { mtimeMs: number | null } }
  }
  interface PluginPanelEvents {
    /** Posted when the worker sees dashboard.html change on disk. */
    'dashboard.changed': { mtimeMs: number | null }
  }
}
