/**
 * The HTML a note may hold, as READMEs do: its tags, their attributes and their alignment.
 *
 * No imports but the files beside it: the panel loads it, and panels cannot reach Node.
 *
 * @module
 */
import type { Align } from './types'

export const HTML_IMAGE = /<img\b[^>]*>/gi
export const HTML_TAG = /<\/?[a-z][^>]*>/gi
/** HTML that lays a block out: from such a tag to its closing one the lines stay together. */
export const HTML_BLOCK_OPEN = /^\s*<(div|p|center|details|table|picture|section)\b[^>]*>/i

/** HTML around badges or an image that does not change how it shows. */
export const INLINE_WRAPPER = /<\/?(?:p|a|span|picture|source)\b[^>]*>|<br\s*\/?>/gi

/** An HTML attribute's value, quoted or not; undefined when the tag has none. */
export function htmlAttribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined
}

/** How a block's opening tag lines up its content: its `align`, or its style's `text-align`. */
export function alignOf(tag: string): Align | undefined {
  const value = (htmlAttribute(tag, 'align') || /text-align\s*:\s*(\w+)/i.exec(htmlAttribute(tag, 'style') || '')?.[1] || '').toLowerCase()
  return value === 'center' || value === 'right' ? value : undefined
}
