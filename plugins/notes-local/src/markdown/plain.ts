/**
 * Markdown as plain text, its marks dropped: a heading's text, a search hit.
 *
 * No imports but the files beside it: the panel loads it, and panels cannot reach Node.
 *
 * @module
 */

/** Inline Markdown a plain-text heading cannot show: emphasis, code and link brackets. */
const INLINE_MARKS = /\*\*|__|\*|`|\[|\]\([^)]*\)|\]/g

/** A Markdown heading as plain text, its inline marks dropped. */
export function headingText(raw: string): string {
  return raw.replace(INLINE_MARKS, '').trim()
}

/**
 * A piece of a note as plain text, for a search hit: its Markdown marks dropped, links and
 * wikilinks as their text. The piece may start or end mid-mark, so half a link goes too.
 */
export function plainSnippet(snippet: string): string {
  return snippet
    .replace(/!?\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2')
    .replace(/!?\[([^\]]*)\]\([^)]*\)?/g, '$1')
    .replace(/\]\([^)]*\)?/g, '')
    .replace(/(^|\s)#{1,6}\s/g, '$1')
    .replace(/(^|\s)[-*+]\s\[.\]\s/g, '$1')
    .replace(/\*\*|__|~~|`|\[\[|\]\]|[[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}
