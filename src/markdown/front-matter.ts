/**
 * The YAML front matter: the note's properties and its tags.
 *
 * No imports but the files beside it: the panel loads it, and panels cannot reach Node.
 *
 * @module
 */
import { isAttachmentName } from './paths'
import type { NoteLink, Property } from './types'

/** Past this many characters a property does not fit a row of the list: the panel draws it under the list, whole. */
export const LONG_PROPERTY_CHARS = 120

const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/
const FRONT_MATTER_BODY = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/

/** The note without its YAML front matter. */
export function stripFrontMatter(text: string): string {
  return text.replace(FRONT_MATTER, '')
}

function unquoted(value: string): string {
  const trimmed = value.trim()
  const quoted = /^(["']).*\1$/.test(trimmed)
  return (quoted ? trimmed.slice(1, -1) : trimmed).replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_whole, target: string, alias?: string) => alias || target)
}

/**
 * The front matter's properties, in order: `key: value`, `key: [a, b]` and `key:` followed by
 * `- item` lines. Nested maps and multi-line strings are left out; so are empty values.
 */
export function frontMatterProperties(text: string): Property[] {
  const match = FRONT_MATTER_BODY.exec(text)
  if (!match) return []
  // `raw`: the values as written, to tell a link to a file from its name as text.
  const found: { label: string; raw: string[] }[] = []
  let current: { label: string; raw: string[] } | null = null
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([^\s#:-][^:]*):(?:\s+(.*))?$/.exec(line)
    if (pair) {
      const raw = (pair[2] || '').trim()
      // `[a, b]` is a list; `[[file]]` alone is one link, not a list of a list.
      const isList = raw.startsWith('[') && raw.endsWith(']') && !/^\[\[[^\]]*\]\]$/.test(raw)
      current = { label: pair[1].trim(), raw: isList ? raw.slice(1, -1).split(',') : raw ? [raw] : [] }
      found.push(current)
      continue
    }
    const item = /^\s*-\s+(.*)$/.exec(line)
    if (item && current) current.raw.push(item[1])
    else if (!/^\s/.test(line)) current = null
  }
  return found
    .map((property) => ({ label: property.label, raw: property.raw.filter((value) => unquoted(value)) }))
    .filter((property) => property.raw.length)
    .map((property) => {
      const values = property.raw.map(unquoted)
      const files = property.raw.map(propertyFile)
      const all = files.filter((file): file is NoteLink => file !== null)
      return { label: property.label, value: values.join(', '), values, ...(all.length === files.length ? { files: all } : {}) }
    })
}

/** The file other than a note a property value links to, `[[plan.docx]]` or `[[plan.docx|The plan]]`, quoted or not; null for anything else. */
function propertyFile(raw: string): NoteLink | null {
  const link = /^\s*["']?\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]["']?\s*$/.exec(raw)
  if (!link) return null
  const target = link[1].trim()
  return isAttachmentName(target) ? { label: (link[2] || '').trim() || target.split('/').pop() || target, target } : null
}

/** The note's tags (Obsidian's `tags` or `tag` property, `#` dropped) and its other properties. */
export function splitTags(properties: readonly Property[]): { tags: string[]; others: Property[] } {
  const isTags = (property: Property): boolean => /^tags?$/i.test(property.label)
  const tags = properties.filter(isTags).flatMap((property) => property.values.flatMap((value) => value.split(/[\s,]+/)))
  return {
    tags: [...new Set(tags.map((tag) => tag.replace(/^#/, '')).filter(Boolean))],
    others: properties.filter((property) => !isTags(property))
  }
}

/**
 * A note's tags, lower case and each once: those of its `tags` property. A `#word` in the text
 * is not counted: it is as often an anchor, a number or part of an address as a tag.
 */
export function noteTags(text: string): string[] {
  return [...new Set(splitTags(frontMatterProperties(text)).tags.map((tag) => tag.toLowerCase()))]
}
