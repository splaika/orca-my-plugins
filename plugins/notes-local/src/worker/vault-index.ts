/**
 * A vault's tree and the files it holds, read once and kept while a watcher follows the disk.
 *
 * @module
 */
import { watch, type FSWatcher } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { TreeItem } from 'orca'
import type { OrcaWorkerApi } from 'orca/worker'
import { isImageName } from '../markdown/paths'
import { compareEntries, isIgnoredChange, isNote, noteTitle, SKIPPED_FOLDERS, toKey } from './vault'
import { knownVault } from './vault-list'

export const MAX_TREE_ENTRIES = 4000

/** Obsidian saves as the person types: changes closer than this reach the panel once. */
const CHANGE_DELAY_MS = 500

export type Index = { items: TreeItem[]; notes: string[]; images: string[]; files: string[]; truncated: boolean }

/**
 * What the worker keeps of a vault: its tree, while a watcher tells it when the disk changes.
 * Without a watcher (the system refused one) the tree is read again on every request.
 */
type Watched = { vault: string; watcher: FSWatcher | null; index: Promise<Index> | null; timer: ReturnType<typeof setTimeout> | null }

const watched = new Map<string, Watched>()

type Walk = { notes: string[]; images: string[]; files: string[]; count: number; truncated: boolean }

/**
 * The folder's tree, folders first, leaving out folders with no notes; stops listing once it
 * holds MAX_TREE_ENTRIES entries. Images and other files stay out of the tree, but the walk
 * remembers them for `![[pic.png]]` and `[[hours.json]]`.
 */
async function walk(root: string, dir: string, state: Walk): Promise<TreeItem[]> {
  let entries: { name: string; isDir: boolean }[]
  try {
    const all = await readdir(dir, { withFileTypes: true })
    // Links are left out: a linked file or folder could lead out of the vault.
    for (const d of all) {
      if (!d.isFile() || isNote(d.name)) continue
      const key = toKey(root, join(dir, d.name))
      state.files.push(key)
      if (isImageName(d.name)) state.images.push(key)
    }
    entries = all
      .filter((d) => (d.isDirectory() ? !SKIPPED_FOLDERS.has(d.name) && !d.name.startsWith('.') : d.isFile() && isNote(d.name)))
      .map((d) => ({ name: d.name, isDir: d.isDirectory() }))
      .sort(compareEntries)
  } catch {
    return []
  }
  const items: TreeItem[] = []
  for (const entry of entries) {
    if (state.count >= MAX_TREE_ENTRIES) {
      state.truncated = true
      break
    }
    state.count++
    const full = join(dir, entry.name)
    const key = toKey(root, full)
    if (entry.isDir) {
      const children = await walk(root, full, state)
      // A folder with no note anywhere under it (attachments, assets) has nothing to open.
      if (children.length) items.push({ key, label: entry.name, icon: 'folder', children })
      else state.count--
    } else {
      state.notes.push(key)
      items.push({ key, label: noteTitle(entry.name), icon: 'file-text' })
    }
  }
  return items
}

async function readIndex(root: string): Promise<Index> {
  const state: Walk = { notes: [], images: [], files: [], count: 0, truncated: false }
  const items = await walk(root, root, state)
  return { items, notes: state.notes, images: state.images, files: state.files, truncated: state.truncated }
}

export function forget(root: string): void {
  const entry = watched.get(root.toLowerCase())
  if (!entry) return
  if (entry.timer) clearTimeout(entry.timer)
  entry.watcher?.close()
  watched.delete(root.toLowerCase())
}

/** Starts watching a vault the first time it is read; a change drops the tree and tells the panels. */
function watchedVault(orca: OrcaWorkerApi, root: string, stored: string): Watched {
  const existing = watched.get(root.toLowerCase())
  if (existing) return existing
  const entry: Watched = { vault: stored, watcher: null, index: null, timer: null }
  watched.set(root.toLowerCase(), entry)
  try {
    entry.watcher = watch(root, { recursive: true }, (_event, filename) => {
      if (filename && isIgnoredChange(String(filename))) return
      entry.index = null
      if (entry.timer) clearTimeout(entry.timer)
      entry.timer = setTimeout(() => {
        entry.timer = null
        orca.panels.post('notes.changed', { vault: entry.vault })
      }, CHANGE_DELAY_MS)
      entry.timer.unref()
    })
    // Neither the watcher nor its timer keeps the worker alive on their own.
    entry.watcher.unref()
    entry.watcher.on('error', () => {
      entry.watcher?.close()
      entry.watcher = null
      entry.index = null
    })
  } catch {
    entry.watcher = null
  }
  return entry
}

export async function vaultIndex(orca: OrcaWorkerApi, vault: string, refresh: boolean = false): Promise<{ root: string; index: Index }> {
  const { root, stored } = await knownVault(orca, vault)
  const entry = watchedVault(orca, root, stored)
  if (refresh || !entry.watcher || !entry.index) {
    const reading = readIndex(root)
    entry.index = entry.watcher ? reading : null
    return { root, index: await reading }
  }
  return { root, index: await entry.index }
}

/** Stops every watcher: the worker is going. */
export function forgetAll(): void {
  for (const root of [...watched.keys()]) forget(root)
}
