/**
 * The pictures a note needs, asked of the worker: its images, and what the worker draws.
 *
 * @module
 */
import { plugin, read, set } from 'orca'
import type { BadgeImage, Segment } from '../../markdown/types'
import { badgeSources, diagramSources, imageSources, ruleSources, swatchSources, vault, type Drawing } from '../state'

/** Asks the worker for the note's images it has not copied yet, one after another. */
export async function loadImages(segments: readonly Segment[]): Promise<void> {
  // The images of the note, those inside its text and the icon a heading shows before its text.
  const targets = segments.flatMap((segment) =>
    segment.kind === 'image'
      ? [segment.target]
      : segment.kind === 'heading' && segment.icon
        ? [segment.icon]
        : segment.kind === 'markdown' && segment.images
          ? segment.images.flatMap((image) => (image.target ? [image.target] : []))
          : []
  )
  for (const target of targets) {
    if (target in read(imageSources)) continue
    let src: string | null = null
    try {
      src = (await plugin.request('notes.image', { vault: read(vault), target })).src
    } catch {
      // Shown by its name, as before images were drawn.
    }
    set(imageSources, { ...read(imageSources), [target]: src })
  }
}

/** The diagrams asked for and not answered yet, so a render does not ask twice. */
const diagramsAsked = new Set<string>()

/** Asks the worker to draw a Mermaid diagram; until it answers, the panel shows a placeholder. */
export async function loadDiagram(key: string, code: string, scheme: 'light' | 'dark'): Promise<void> {
  if (diagramsAsked.has(key)) return
  diagramsAsked.add(key)
  let drawing: Drawing | null = null
  try {
    const answer = await plugin.request('notes.diagram', { code, scheme })
    drawing = answer.src ? { src: answer.src, width: answer.width } : null
  } catch {
    // Shown as code, as before diagrams were drawn.
  }
  diagramsAsked.delete(key)
  set(diagramSources, { ...read(diagramSources), [key]: drawing })
}

/** Asks the worker for the color swatches not drawn yet, all at once. */
export async function loadSwatches(colors: string[]): Promise<void> {
  const key = (color: string): string => `swatch:${color}`
  const missing = colors.filter((color) => !(color in read(swatchSources)) && !diagramsAsked.has(key(color)))
  if (!missing.length) return
  missing.forEach((color) => diagramsAsked.add(key(color)))
  let srcs: (string | null)[] = missing.map(() => null)
  try {
    srcs = (await plugin.request('notes.swatches', { colors: missing })).srcs
  } catch {
    // No line: the heading reads without it.
  }
  missing.forEach((color) => diagramsAsked.delete(key(color)))
  set(swatchSources, { ...read(swatchSources), ...Object.fromEntries(missing.map((color, index) => [color, srcs[index] ?? null])) })
}

/** Asks the worker for the section lines not drawn yet, all at once. */
export async function loadRules(colors: string[]): Promise<void> {
  const missing = colors.filter((color) => !(color in read(ruleSources)) && !diagramsAsked.has(color))
  if (!missing.length) return
  missing.forEach((color) => diagramsAsked.add(color))
  let srcs: (string | null)[] = missing.map(() => null)
  try {
    srcs = (await plugin.request('notes.rules', { colors: missing })).srcs
  } catch {
    // A plain rule instead.
  }
  missing.forEach((color) => diagramsAsked.delete(color))
  set(ruleSources, { ...read(ruleSources), ...Object.fromEntries(missing.map((color, index) => [color, srcs[index] ?? null])) })
}

/** Asks the worker to draw a row of README badges; until it answers, a placeholder. */
export async function loadBadges(key: string, items: BadgeImage[], centre: boolean): Promise<void> {
  if (diagramsAsked.has(key)) return
  diagramsAsked.add(key)
  let drawing: Drawing | null = null
  try {
    const answer = await plugin.request('notes.badges', { items, centre })
    drawing = answer.src ? { src: answer.src, width: answer.width } : null
  } catch {
    // Their texts instead.
  }
  diagramsAsked.delete(key)
  set(badgeSources, { ...read(badgeSources), [key]: drawing })
}
