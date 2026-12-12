/**
 * A line of text as runs the panel draws itself, so its links to notes and files can be pressed.
 *
 * No imports but the files beside it: the panel loads it, and panels cannot reach Node.
 *
 * @module
 */
import { HTML_TAG } from './html'
import { markdownFileAddress, markdownNoteAddress } from './links'
import { isAttachmentName, joinNotePath, noteTitleOf } from './paths'
import type { Inline, ListLine } from './types'

/** Code, a wikilink, a Markdown link or image, bold text, or a web address, in a line of text. */
const INLINE =
  /(`+)([\s\S]*?)\1|(!?)\[\[((?:[^\]|#]|\](?!\]))+)(#[^\]|]*)?(?:\|([^\]]+))?\]\]|(!?)\[([^\]]*)\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|<(https?:\/\/[^>\s]+)>|(https?:\/\/[^\s<>)\]]+)/g

/** Text with the marks the panel cannot draw taken out: HTML tags, emphasis, strikethrough, escapes. */
function plainInline(text: string): string {
  return text
    .replace(HTML_TAG, '')
    .replace(/~~/g, '')
    .replace(/(^|[^*\\])\*(?=\S)([^*]+?)\*/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!|~])/g, '$1')
}

/**
 * A line of text as runs the panel draws: its links to notes and files as links that open
 * them, web links as they were, bold and code kept; italics and strikethrough read as plain
 * text, which Orca's Text cannot show.
 */
export function inlineRuns(line: string, notePath: string, bold: boolean = false): Inline[] {
  const runs: Inline[] = []
  const text = (value: string, code: boolean = false): void => {
    const shown = code ? value : plainInline(value)
    if (!shown) return
    const last = runs[runs.length - 1]
    if (last && last.kind === 'text' && Boolean(last.bold) === bold && Boolean(last.code) === code) last.text += shown
    else runs.push({ kind: 'text', text: shown, ...(bold ? { bold } : {}), ...(code ? { code } : {}) })
  }
  let at = 0
  for (const match of line.matchAll(INLINE)) {
    text(line.slice(at, match.index))
    at = (match.index || 0) + match[0].length
    if (match[1] !== undefined) text(match[2].trim(), true)
    else if (match[4] !== undefined) {
      const target = match[4].trim()
      const shown = (match[6] || '').trim() || (isAttachmentName(target) ? target.split('/').pop() || target : target + (match[5] || ''))
      if (match[3] === '!') text(`(${shown})`)
      else runs.push({ kind: isAttachmentName(target) ? 'file' : 'note', text: shown, target })
    } else if (match[8] !== undefined) {
      const address = match[9] || match[10] || ''
      const label = plainInline(match[8]).replace(/`/g, '').trim()
      const note = markdownNoteAddress(address)
      const file = markdownFileAddress(address)
      if (match[7] === '!') text(label ? `(${label})` : '')
      else if (/^(https?:\/\/|mailto:)/i.test(address)) runs.push({ kind: 'link', text: label || address, href: address })
      else if (note !== null) runs.push({ kind: 'note', text: label || noteTitleOf(note), target: joinNotePath(notePath, note) })
      else if (file !== null) runs.push({ kind: 'file', text: label || file.split('/').pop() || file, target: joinNotePath(notePath, file) })
      else text(label)
    } else if (match[11] !== undefined || match[12] !== undefined) {
      for (const run of inlineRuns(match[11] ?? match[12], notePath, true)) {
        const last = runs[runs.length - 1]
        if (run.kind === 'text' && last && last.kind === 'text' && last.bold && !last.code && !run.code) last.text += run.text
        else runs.push(run)
      }
    } else {
      // A bare address: the punctuation that ends the sentence is not part of it.
      const address = match[13] || match[14]
      const tail = match[13] ? '' : (/[.,;:!?]+$/.exec(address) || [''])[0]
      const href = tail ? address.slice(0, -tail.length) : address
      runs.push({ kind: 'link', text: href, href })
      text(tail)
    }
  }
  text(line.slice(at))
  return runs
}

/** Whether a line links to a note or a file, outside code: the links Orca's Markdown cannot open. */
export function hasVaultLinks(line: string, notePath: string): boolean {
  return inlineRuns(line, notePath).some((run) => run.kind === 'note' || run.kind === 'file')
}

/** `- item`, `* item`, `1. item`: the indent, the marker and the text. */
export const LIST_ITEM = /^([ \t]*)([-*+]|\d+[.)])\s+(.*)$/

export function listLine(line: string, notePath: string): ListLine | null {
  const item = LIST_ITEM.exec(line)
  if (!item) return null
  return { level: Math.floor(item[1].replace(/\t/g, '  ').length / 2), marker: /\d/.test(item[2]) ? item[2].replace(')', '.') : '•', runs: inlineRuns(item[3], notePath) }
}
