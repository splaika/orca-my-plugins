// Names where an item came from: the Orca Bot whose folder the chat ran in, or the project folder.
import path from 'node:path'
import type { ItemSource } from './types.ts'

export type SourceEnv = {
  home: string
  platform: string
  /** File contents, or null when it does not exist. May throw on other errors. */
  readText(p: string): string | null
}

/** A workspace Orca knows (from `workspace.list`), used to name non-Bot folders. */
export type KnownWorkspace = { path: string; name: string }

export type ResolvedSource = ItemSource & {
  /** Folder to open the item's tab in (`orca tab create --worktree path:<this>`), or null. */
  openPath: string | null
}

const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
const inside = (p: string, root: string): boolean => {
  const c = norm(p)
  const r = norm(root)
  return !!r && (c === r || c.startsWith(r + '/'))
}
const base = (p: string): string => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p

/** Bot folder name for a cwd under `<home>/.orca/bots/<folder>`, else null. */
export function botFolderOf(cwd: string, home: string): string | null {
  const bots = norm(path.posix.join(home.replace(/\\/g, '/'), '.orca', 'bots'))
  const c = norm(cwd)
  if (!c.startsWith(bots + '/')) return null
  const folder = cwd.replace(/\\/g, '/').slice(bots.length + 1).split('/')[0]
  return folder || null
}

export function createSourceResolver(env: SourceEnv, log?: (msg: string) => void) {
  const p = env.platform === 'win32' ? path.win32 : path.posix
  const botsDir = p.join(env.home, '.orca', 'bots')
  /** folder -> bot name (null = bot.json missing or unreadable). Cleared by `reset`. */
  const botNames = new Map<string, string | null>()

  function botName(folder: string): string | null {
    const key = folder.toLowerCase()
    if (botNames.has(key)) return botNames.get(key) ?? null
    let name: string | null = null
    try {
      const text = env.readText(p.join(botsDir, folder, 'bot.json'))
      if (text !== null) {
        const v: unknown = JSON.parse(text)
        const n = v && typeof v === 'object' ? (v as { name?: unknown }).name : undefined
        if (typeof n === 'string' && n.trim()) name = n.trim()
      }
    } catch (e) {
      log?.(`sources: cannot read bot.json of ${folder}: ${e instanceof Error ? e.message : String(e)}`)
    }
    botNames.set(key, name)
    return name
  }

  function resolve(cwd: string, workspaces: KnownWorkspace[] = []): ResolvedSource {
    const folder = cwd ? botFolderOf(cwd, env.home) : null
    if (folder) {
      return { kind: 'bot', name: botName(folder) ?? folder, openPath: p.join(botsDir, folder) }
    }
    let best: KnownWorkspace | null = null
    for (const w of workspaces) {
      if (w.path && inside(cwd, w.path) && (!best || w.path.length > best.path.length)) best = w
    }
    if (best) return { kind: 'project', name: best.name || base(best.path), openPath: best.path }
    return { kind: 'project', name: cwd ? base(cwd) : '不明', openPath: null }
  }

  return {
    resolve,
    /** Forget cached bot names (a Bot may have been renamed). */
    reset: () => botNames.clear()
  }
}

export type SourceResolver = ReturnType<typeof createSourceResolver>
