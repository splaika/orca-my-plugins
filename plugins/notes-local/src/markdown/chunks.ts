/**
 * Long Markdown cut into pieces that fit Orca's limit on a text.
 *
 * No imports but the files beside it: the panel loads it, and panels cannot reach Node.
 *
 * @module
 */
import { fenceAfter } from './code'

/** Where the Markdown is split when it can be: at the next blank line past this many characters. */
const MAX_CHUNK_CHARS = 6000
/** Orca refuses a text over 16 KiB: past this many UTF-8 bytes a piece is cut at any line. */
const MAX_CHUNK_BYTES = 15000

export const TABLE_LINE = /^\s*\|/
const TABLE_RULE = /^\s*\|?\s*:?-{3,}/

/** The text's size in UTF-8, the measure Orca's limit uses. */
export function utf8Length(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code < 0xdc00) {
      bytes += 4
      i++
    } else bytes += 3
  }
  return bytes
}

/** A line too long for any piece, cut into lines that fit. */
function splitLongLine(line: string, maxBytes: number): string[] {
  if (utf8Length(line) <= maxBytes) return [line]
  const pieces: string[] = []
  let piece = ''
  for (const char of line) {
    if (utf8Length(piece) + utf8Length(char) > maxBytes) {
      pieces.push(piece)
      piece = ''
    }
    piece += char
  }
  return piece ? [...pieces, piece] : pieces
}

/** The header and rule of the table `current` ends in, when `line` carries that table on. */
function openTableHeader(current: readonly string[], line: string): string[] {
  if (!TABLE_LINE.test(line)) return []
  let start = current.length
  while (start > 0 && TABLE_LINE.test(current[start - 1])) start--
  const table = current.slice(start)
  return table.length >= 2 && TABLE_RULE.test(table[1]) ? table.slice(0, 2) : []
}

/**
 * Splits long Markdown so each piece fits Orca's limit: at blank lines outside code fences when
 * it can; at any line past `maxBytes`, closing an open fence and opening it again in the next
 * piece, and repeating an open table's header.
 */
export function chunkMarkdown(text: string, maxChars: number = MAX_CHUNK_CHARS, maxBytes: number = MAX_CHUNK_BYTES): string[] {
  if (text.length <= maxChars && utf8Length(text) <= maxBytes) return text.trim() ? [text] : []
  const chunks: string[] = []
  let current: string[] = []
  let size = 0
  let bytes = 0
  let fence: string | null = null
  let fenceLine = ''
  const push = (line: string): void => {
    current.push(line)
    size += line.length + 1
    bytes += utf8Length(line) + 1
  }
  const flush = (): void => {
    if (current.join('').trim()) chunks.push(current.join('\n'))
    current = []
    size = 0
    bytes = 0
  }
  for (const whole of text.split('\n')) {
    for (const line of splitLongLine(whole, Math.floor(maxBytes / 2))) {
      if (current.length && bytes + utf8Length(line) + 1 > maxBytes) {
        const header = fence === null ? openTableHeader(current, line) : []
        if (fence !== null) push(fence)
        flush()
        if (fence !== null) push(fenceLine)
        header.forEach(push)
      }
      const next = fenceAfter(line, fence)
      if (fence === null && next !== null) fenceLine = line
      const canBreak = fence === null && next === null && line.trim() === '' && size >= maxChars
      fence = next
      if (canBreak) {
        flush()
        continue
      }
      push(line)
    }
  }
  flush()
  return chunks
}
