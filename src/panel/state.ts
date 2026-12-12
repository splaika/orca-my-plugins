/**
 * What the panel knows: its atoms and the few helpers every module of the panel uses.
 *
 * The atoms kept from one session to the next are here too. It asks the worker nothing:
 * src/panel/actions/ does.
 *
 * @module
 */
import { atom, env, set, type TreeItem } from 'orca'
import type { NoteLink, Property, Segment } from '../markdown/types'
import type { NoteFile } from '../protocol'
import { format, messagesFor, WORKER_ERRORS, type MessageKey } from './i18n'

export type View = 'notes' | 'search' | 'vaults' | 'reading'
/** A link of the open note: `path` is the note it leads to, null when there is none, undefined when unknown. */
export type ResolvedLink = NoteLink & { path?: string | null }
/** `files`: the files the text mentions, listed below it; `placed`: those on lines of their own, drawn where they are. */
export type OpenNote = { path: string; title: string; segments: Segment[]; links: ResolvedLink[]; files: ResolvedLink[]; placed: ResolvedLink[]; properties: Property[] }

export const vaults = atom<string[]>([])
/** False until the worker has answered with the vault list: until then, no "add a vault". */
export const vaultsLoaded = atom(false)
export const vault = atom('vault', '', { persist: 'plugin' })
export const lastNote = atom('lastNote', '', { persist: 'plugin' })
/**
 * Where the person has been in the panel, oldest first, and which step is shown: back and
 * forward walk it, as in a browser. A step is a view (`notes`, `search`, `vaults`) or a note
 * (`note:` and its path).
 */
export const steps = atom('steps', [] as string[], { persist: 'plugin' })
export const stepsAt = atom('stepsAt', -1, { persist: 'plugin' })

/** The notes read last, newest first and each once: the search view lists them, and the person can clear them. Apart from the trail, so clearing them leaves back and forward as they were. */
export const recent = atom('recent', [] as string[], { persist: 'plugin' })

export const view = atom<View>('notes')
export const tree = atom<TreeItem[] | null>(null)
export const truncated = atom(false)
/** How many entries the worker lists at most, as it answered with the tree. */
export const treeLimit = atom(0)
export const expanded = atom('expanded', [] as string[], { persist: 'plugin' })
export const note = atom<OpenNote | null>(null)
export const query = atom('')
/** What the notes tree is narrowed to, by name. */
export const treeFilter = atom('')
export const results = atom<NoteFile[] | null>(null)
export const resultsTruncated = atom(false)
/** While the tree is filtered, the folders the person folded: the rest, on the way to a match, are open. Emptied when the filter changes. */
export const filterFolded = atom<string[]>([])
/** The folders of the search results the person folded. Emptied by a new search. */
export const foldedGroups = atom<string[]>([])
/** How the search view orders the tags: the most used first, or from A to Z. Remembered. */
export const tagOrder = atom('tagOrder', 'used' as 'used' | 'az', { persist: 'plugin' })
/** The vault's tags and how many notes have each; null until asked for, and again when the vault changes. */
export const vaultTags = atom<{ tag: string; count: number }[] | null>(null)
/** The notes linking to the open one; null while they are being looked for. */
export const backlinks = atom<NoteFile[] | null>(null)
/** Each image target of the vault as a plugin file (`cache/…`), or null when it cannot be shown. */
export const imageSources = atom<Record<string, string | null>>({})
/** A drawing the worker made (a diagram, a row of badges): its PNG in the plugin and its width in CSS pixels. */
export type Drawing = { src: string; width: number }
/** Each Mermaid diagram, by its colors and code, as a PNG of the plugin, or null when it cannot be drawn. */
export const diagramSources = atom<Record<string, Drawing | null>>({})
/** Each row of README badges, by their addresses and alignment, as a PNG of the plugin, or null when it cannot be drawn. */
export const badgeSources = atom<Record<string, Drawing | null>>({})
/** The line under a section heading, by its color, as a PNG of the plugin, or null when it cannot be drawn. */
export const ruleSources = atom<Record<string, string | null>>({})
/** One pixel of each section color, as a PNG of the plugin, or null when it cannot be drawn: stretched into the line under a subsection. */
export const swatchSources = atom<Record<string, string | null>>({})
/**
 * How a section's heading shows its section: a light tint of one of Orca's colored surfaces
 * (this build's default), the line in its own color (upstream's look), or nothing. Remembered.
 */
export type SectionStyle = 'tint' | 'line' | 'off'
export const sectionStyle = atom('sectionStyle', 'tint' as SectionStyle, { persist: 'plugin' })
/** Whether the open note's properties are unfolded; remembered from one note to the next. */
export const propertiesOpen = atom('propertiesOpen', false, { persist: 'plugin' })
/**
 * Counts the presses of "back to top". The views below the head scroll in a box keyed by it:
 * Orca gives a panel no way to scroll, so a new key draws the box again, at its top.
 */
export const toTop = atom(0)
export const newVault = atom('')
export const problem = atom('')

/** The texts in Orca's language; reading it while rendering follows a language change. */
export function text(key: MessageKey, values?: Record<string, string | number>): string {
  return format(messagesFor(env.locale)[key], values)
}

export function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() || path
}

/** A worker error by its code, in the person's language; anything else as it came. */
export function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  const key = WORKER_ERRORS[message]
  return key ? text(key) : message
}

export async function guarded(action: () => Promise<void>): Promise<void> {
  set(problem, '')
  try {
    await action()
  } catch (error) {
    set(problem, errorText(error))
  }
}
