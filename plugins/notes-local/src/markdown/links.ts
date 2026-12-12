/**
 * The notes and files a note links to, as wikilinks or Markdown links.
 *
 * No imports but the files beside it: the panel loads it, and panels cannot reach Node.
 *
 * @module
 */
import { eachProse, stripComments } from './code'
import { stripFrontMatter } from './front-matter'
import { isAttachmentName, isImageName, joinNotePath, noteTitleOf, safeDecode } from './paths'
import type { NoteLink } from './types'

/** A target may hold a lone `]`, as in `[[[V] Hours.json]]`: only `]]` ends it. */
const WIKILINK = /(!?)\[\[((?:[^\]|#]|\](?!\]))+)(#[^\]|]*)?(?:\|([^\]]+))?\]\]/g
/** `[text](note.md)` and `[text](<a note.md>)`, with an optional title after the address. */
const MARKDOWN_LINK = /(!?)\[([^\]]*)\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)/g

/** The note path a Markdown link's address names, or null for a web address or another file. */
export function markdownNoteAddress(address: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(address)) return null
  const path = safeDecode(address.split('#')[0])
  return path.toLowerCase().endsWith('.md') ? path : null
}

/** `[[note|alias]]` as bold text (the panel lists the links below the note); embeds as a note. */
export function replaceWikilinks(text: string): string {
  return text.replace(WIKILINK, (_whole, embed: string, target: string, heading: string | undefined, alias: string | undefined) => {
    const shown = (alias || target + (heading || '')).trim()
    return embed === '!' ? `*(${shown})*` : `**${shown}**`
  })
}

/** Both kinds of note link as bold text: `[[wikilinks]]` and `[text](note.md)`. Web links stay. */
export function replaceNoteLinks(text: string): string {
  return replaceWikilinks(text).replace(MARKDOWN_LINK, (whole, embed: string, label: string, angled?: string, bare?: string) => {
    const path = markdownNoteAddress(angled || bare || '')
    if (path === null) return whole
    const shown = label.trim() || noteTitleOf(path)
    return embed === '!' ? `*(${shown})*` : `**${shown}**`
  })
}

/**
 * The distinct notes a note links to, in order: `[[wikilinks]]` by their target, Markdown links
 * as the vault path they lead to from `notePath`. Embeds, code and comments are left out.
 */
export function noteLinks(text: string, notePath: string): NoteLink[] {
  const links: NoteLink[] = []
  const seen = new Set<string>()
  const add = (label: string, target: string): void => {
    const key = target.toLowerCase()
    if (!target || seen.has(key)) return
    seen.add(key)
    links.push({ label, target })
  }
  eachProse(stripComments(stripFrontMatter(text)), (prose) => {
    for (const match of prose.matchAll(WIKILINK)) {
      if (match[1] !== '!' && !isAttachmentName(match[2].trim())) add(match[2].trim(), match[2].trim())
    }
    for (const match of prose.matchAll(MARKDOWN_LINK)) {
      const path = markdownNoteAddress(match[3] || match[4] || '')
      if (match[1] !== '!' && path !== null) add(match[2].trim() || noteTitleOf(path), joinNotePath(notePath, path))
    }
  })
  return links
}

/** The local file other than a note a Markdown link's address names; null for a web address or a note. */
export function markdownFileAddress(address: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(address)) return null
  const path = safeDecode(address.split('#')[0])
  return isAttachmentName(path) ? path : null
}

/**
 * The distinct files other than notes a note links to or embeds, in order (`[[hours.json]]`,
 * `![[plan.pdf]]`, `[plan](files/plan.pdf)`): wikilinks by their target, which the worker looks
 * up as Obsidian does, Markdown links as the vault path they lead to. Embedded images are left
 * out, since the note draws them; so are code and comments.
 */
export function fileLinks(text: string, notePath: string): NoteLink[] {
  const links: NoteLink[] = []
  const seen = new Set<string>()
  eachProse(stripComments(stripFrontMatter(text)), (prose) => {
    // A line of file links alone is drawn where it is, as rows that open them.
    if (fileLineLinks(prose, notePath)) return
    for (const link of fileLinksIn(prose, notePath).links) {
      const key = link.target.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      links.push(link)
    }
  })
  return links
}

/** The file links in a piece of prose, in order, and the prose with them taken out. */
function fileLinksIn(prose: string, notePath: string): { links: NoteLink[]; rest: string } {
  const found: { at: number; link: NoteLink }[] = []
  let rest = prose.replace(WIKILINK, (whole, embed: string, rawTarget: string, _heading: string | undefined, alias: string | undefined, at: number) => {
    const target = rawTarget.trim()
    if (!isAttachmentName(target) || (embed === '!' && isImageName(target))) return whole
    found.push({ at, link: { label: (alias || '').trim() || target.split('/').pop() || target, target } })
    return ''
  })
  rest = rest.replace(MARKDOWN_LINK, (whole, embed: string, label: string, angled: string | undefined, bare: string | undefined) => {
    const path = markdownFileAddress(angled || bare || '')
    if (path === null || (embed === '!' && isImageName(path))) return whole
    found.push({ at: Infinity, link: { label: label.trim() || path.split('/').pop() || path, target: joinNotePath(notePath, path) } })
    return ''
  })
  return { links: found.sort((a, b) => a.at - b.at).map((item) => item.link), rest }
}

/**
 * The files a line links to when it holds nothing else (`![[hours.json]]`, `- [[plan.pdf]]`):
 * the panel draws them there as rows that open them, since Orca's Markdown cannot open a file.
 * Null for any other line.
 */
export function fileLineLinks(line: string, notePath: string): NoteLink[] | null {
  const { links, rest } = fileLinksIn(line, notePath)
  return links.length && !rest.replace(/^\s*(?:[-*+]|\d+[.)])\s/, '').replace(/[\s,;·|]/g, '') ? links : null
}
