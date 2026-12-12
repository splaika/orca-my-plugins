/**
 * Opening a note, and following what it links to.
 *
 * @module
 */
import { plugin, read, set } from 'orca'
import { frontMatterProperties } from '../../markdown/front-matter'
import { fileLinks, noteLinks } from '../../markdown/links'
import { folderCrumbs } from '../../markdown/sections'
import { noteSegments } from '../../markdown/segments'
import type { NoteLink } from '../../markdown/types'
import type { NoteFile } from '../../protocol'
import { backlinks, expanded, lastNote, note, recent, steps, stepsAt, text, vault, view, type ResolvedLink, type View } from '../state'
import { loadImages } from './drawings'
import { NOTE_STEP, recordStep } from './navigation'

const MAX_RECENT = 10

/** The note each link leads to; unknown (pressing resolves it then) when the worker cannot say. */
async function resolveLinks(links: NoteLink[]): Promise<ResolvedLink[]> {
  if (!links.length) return []
  try {
    const answer = await plugin.request('notes.resolve', { vault: read(vault), targets: links.map((link) => link.target) })
    return links.map((link, index) => ({ ...link, path: answer.paths[index] }))
  } catch {
    return links
  }
}

/** The vault file each file link names; unknown (pressing tries anyway) when the worker cannot say. */
async function resolveFiles(links: NoteLink[]): Promise<ResolvedLink[]> {
  if (!links.length) return []
  try {
    const answer = await plugin.request('notes.resolveFiles', { vault: read(vault), targets: links.map((link) => link.target) })
    return links.map((link, index) => ({ ...link, path: answer.paths[index] }))
  } catch {
    return links
  }
}

export async function openFile(link: ResolvedLink): Promise<void> {
  await plugin.request('notes.openFile', { vault: read(vault), path: link.path || link.target })
}

async function loadBacklinks(path: string): Promise<void> {
  set(backlinks, null)
  let found: NoteFile[] = []
  try {
    found = (await plugin.request('notes.backlinks', { vault: read(vault), path })).results
  } catch {
    // The backlinks are extra: the note reads the same without them.
  }
  const open = read(note)
  if (open && open.path === path) set(backlinks, found)
}

/**
 * Reads a note into the panel; `show` switches to it, otherwise the current view stays.
 * `record` adds it to the trail when it is shown; going back or forward, or reading the
 * same note again, leaves the trail as it is.
 */
export async function openNote(path: string, show: boolean = true, record: boolean = true): Promise<void> {
  const answer = await plugin.request('notes.read', { vault: read(vault), path })
  if (record && show) recordStep(NOTE_STEP + answer.path)
  if (show) set(recent, [answer.path, ...read(recent).filter((path) => path !== answer.path)].slice(0, MAX_RECENT))
  const changed = read(note)?.path !== answer.path
  const segments = noteSegments(answer.text, answer.path)
  const properties = frontMatterProperties(answer.text)
  // The files drawn where they are: on lines of their own, and as the values of a property.
  const onLines = [...segments.flatMap((segment) => (segment.kind === 'files' ? segment.items : [])), ...properties.flatMap((property) => property.files || [])]
  const [links, files, placed] = await Promise.all([resolveLinks(noteLinks(answer.text, answer.path)), resolveFiles(fileLinks(answer.text, answer.path)), resolveFiles(onLines)])
  set(note, {
    path: answer.path,
    title: answer.title,
    segments,
    links,
    files,
    placed,
    properties
  })
  set(lastNote, answer.path)
  // The tree is open down to the note read, so it is in sight there.
  const folders = folderCrumbs(answer.path).map((crumb) => crumb.path)
  if (folders.some((folder) => !read(expanded).includes(folder))) set(expanded, [...new Set([...read(expanded), ...folders])])
  if (show) set(view, 'reading')
  if (changed || show) void loadBacklinks(answer.path)
  void loadImages(segments)
}

/** Shows the step before (-1) or after (1) the one shown in the trail; a note gone since is skipped over. */
export async function walkTrail(direction: -1 | 1): Promise<void> {
  for (let at = read(stepsAt) + direction; at >= 0 && at < read(steps).length; at += direction) {
    const step = read(steps)[at]
    try {
      if (step.startsWith(NOTE_STEP)) await openNote(step.slice(NOTE_STEP.length), true, false)
      else set(view, step as View)
      set(stepsAt, at)
      return
    } catch {
      // Moved or deleted since it was read: on to the next.
    }
  }
}

export async function followLink(link: ResolvedLink): Promise<void> {
  const path = link.path === undefined ? (await plugin.request('notes.resolve', { vault: read(vault), targets: [link.target] })).paths[0] : link.path
  if (!path) throw new Error(text('noLinkedNote', { target: link.target }))
  await openNote(path)
}

export async function openInObsidian(path: string): Promise<void> {
  await plugin.request('notes.openInObsidian', { vault: read(vault), path })
}
