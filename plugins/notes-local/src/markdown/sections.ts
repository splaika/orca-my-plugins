/**
 * Where a note sits, its title, and the sections of its body with a color each.
 *
 * No imports but the files beside it: the panel loads it, and panels cannot reach Node.
 *
 * @module
 */
import type { Align, Crumb, Segment } from './types'

/** The folders a note sits in, outermost first: `A/B/note.md` gives `A` and `A/B`. */
export function folderCrumbs(notePath: string): Crumb[] {
  const folders = notePath.split('/').slice(0, -1)
  return folders.map((label, index) => ({ label, path: folders.slice(0, index + 1).join('/') }))
}

/**
 * The note's title and the segments under it: a `#` heading that opens the note is its title,
 * so it is not drawn twice; otherwise the file name is.
 */
export function splitTitle(segments: readonly Segment[], fileTitle: string): { title: string; icon?: string; align?: Align; body: Segment[] } {
  const [first, ...rest] = segments
  if (first && first.kind === 'heading' && first.level === 1) {
    return { title: first.text, ...(first.icon ? { icon: first.icon } : {}), ...(first.align ? { align: first.align } : {}), body: rest }
  }
  return { title: fileTitle, body: [...segments] }
}

/**
 * The section each segment belongs to, from 0: every `##` heading starts the next one, and
 * what comes before the first heading counts as section 0.
 */
export function sectionIndexes(segments: readonly Segment[]): number[] {
  let section = -1
  return segments.map((segment) => {
    if (segment.kind === 'heading' && segment.level === 2) section++
    return Math.max(section, 0)
  })
}

/**
 * A section's own color, as `#rrggbb`: the hue turns by the golden angle from one section to
 * the next, so no two sections of a note share a color however many it has, and neighbours
 * are far apart. Orca's four tones would repeat from the fifth section on.
 */
export function sectionColor(index: number, scheme: 'light' | 'dark'): string {
  const hue = (225 + index * 137.508) % 360
  const saturation = scheme === 'dark' ? 0.7 : 0.62
  const lightness = scheme === 'dark' ? 0.66 : 0.46
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation
  const second = chroma * (1 - Math.abs(((hue / 60) % 2) - 1))
  const [r, g, b] = hue < 60 ? [chroma, second, 0] : hue < 120 ? [second, chroma, 0] : hue < 180 ? [0, chroma, second] : hue < 240 ? [0, second, chroma] : hue < 300 ? [second, 0, chroma] : [chroma, 0, second]
  const hex = (value: number): string => Math.round((value + lightness - chroma / 2) * 255).toString(16).padStart(2, '0')
  return `#${hex(r)}${hex(g)}${hex(b)}`
}
