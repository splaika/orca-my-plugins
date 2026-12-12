/**
 * What is read out of the notes of a vault: a note's text, the search, the tags and the backlinks.
 *
 * @module
 */
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { noteTags } from '../markdown/front-matter'
import { noteLinks } from '../markdown/links'
import type { NoteFile } from '../protocol'
import { noteTitle, resolveWikilink, snippetAt } from './vault'
import type { Index } from './vault-index'
import { invalid } from './vault-list'

const MAX_NOTE_BYTES = 1024 * 1024

const MAX_SEARCH_RESULTS = 50
const MAX_BACKLINKS = 50

/** The links each note makes, kept until the file changes, for the backlinks. */
const linkCache = new Map<string, { mtimeMs: number; targets: string[] }>()

/** A note's text when it is small enough to read; null otherwise or when it cannot be read. */
async function readSmallNote(file: string): Promise<string | null> {
  try {
    if ((await stat(file)).size > MAX_NOTE_BYTES) return null
    return await readFile(file, 'utf8')
  } catch {
    return null
  }
}

export async function readNote(file: string): Promise<string> {
  if ((await stat(file)).size > MAX_NOTE_BYTES) throw invalid('note_too_large')
  return readFile(file, 'utf8')
}

export async function searchVault(root: string, notes: readonly string[], query: string): Promise<{ results: NoteFile[]; truncated: boolean }> {
  const wanted = query.trim().toLowerCase()
  if (!wanted) return { results: [], truncated: false }
  // `#tag` looks for the notes with that tag, or one nested under it, not for the text.
  const tag = /^#[^\s#]+$/.test(wanted) ? wanted.slice(1).replace(/\/+$/, '') : ''
  const results: NoteFile[] = []
  for (const key of notes) {
    const name = noteTitle(key)
    let hit: NoteFile | null = !tag && name.toLowerCase().includes(wanted) ? { path: key, name } : null
    if (tag) {
      const text = await readSmallNote(join(root, key))
      if (text !== null && noteTags(text).some((has) => has === tag || has.startsWith(`${tag}/`))) hit = { path: key, name }
    } else if (!hit) {
      const text = await readSmallNote(join(root, key))
      const at = text === null ? -1 : text.toLowerCase().indexOf(wanted)
      if (text !== null && at >= 0) hit = { path: key, name, snippet: snippetAt(text, at, wanted.length) }
    }
    if (!hit) continue
    if (results.length >= MAX_SEARCH_RESULTS) return { results, truncated: true }
    results.push(hit)
  }
  return { results, truncated: false }
}

/** The tags of a vault as it was indexed: counted once, until the vault changes and is indexed again. */
const tagCounts = new WeakMap<Index, Promise<{ tag: string; count: number }[]>>()

async function countTags(root: string, notes: readonly string[]): Promise<{ tag: string; count: number }[]> {
  const counts = new Map<string, number>()
  for (const key of notes) {
    const text = await readSmallNote(join(root, key))
    if (text !== null) for (const tag of noteTags(text)) counts.set(tag, (counts.get(tag) || 0) + 1)
  }
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

/** The link targets a note makes, read once per version of the file. */
async function linkTargets(root: string, key: string): Promise<string[]> {
  const file = join(root, key)
  try {
    const { mtimeMs, size } = await stat(file)
    const cached = linkCache.get(file)
    if (cached && cached.mtimeMs === mtimeMs) return cached.targets
    const targets = size > MAX_NOTE_BYTES ? [] : noteLinks(await readFile(file, 'utf8'), key).map((link) => link.target)
    linkCache.set(file, { mtimeMs, targets })
    return targets
  } catch {
    return []
  }
}

export async function backlinks(root: string, notes: readonly string[], path: string): Promise<NoteFile[]> {
  const wanted = path.toLowerCase()
  const results: NoteFile[] = []
  for (const key of notes) {
    if (key.toLowerCase() === wanted) continue
    const targets = await linkTargets(root, key)
    if (targets.some((target) => resolveWikilink(notes, target)?.toLowerCase() === wanted)) {
      results.push({ path: key, name: noteTitle(key) })
      if (results.length >= MAX_BACKLINKS) break
    }
  }
  return results
}

/** The vault's tags and how many notes have each, the most used first. */
export function vaultTags(root: string, index: Index): Promise<{ tag: string; count: number }[]> {
  let counted = tagCounts.get(index)
  if (!counted) {
    counted = countTags(root, index.notes)
    tagCounts.set(index, counted)
  }
  return counted
}

/** Drops the links kept of every note: the worker is going. */
export function forgetLinks(): void {
  linkCache.clear()
}
