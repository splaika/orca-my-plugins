/**
 * A note's body as the segments the panel draws, in order.
 *
 * No imports but the files beside it: the panel loads it, and panels cannot reach Node.
 *
 * @module
 */
import { chunkMarkdown, TABLE_LINE } from './chunks'
import { fenceAfter, mapOutsideCode, stripComments } from './code'
import { stripFrontMatter } from './front-matter'
import { alignOf, HTML_BLOCK_OPEN, HTML_IMAGE, HTML_TAG, htmlAttribute } from './html'
import { badgesOnLine, htmlImageOnLine, imageOnLine, inlineImages, vaultImage } from './images'
import { hasVaultLinks, inlineRuns, LIST_ITEM, listLine } from './inline'
import { fileLineLinks, replaceNoteLinks } from './links'
import { headingText } from './plain'
import type { CalloutTone, HeadingLevel, Segment, Task, TaskStatus } from './types'

const CALLOUT_START = /^>\s*\[!([A-Za-z-]+)\][+-]?\s*(.*)$/
const QUOTE_LINE = /^>\s?/

const MERMAID_FENCE = /^\s*(`{3,}|~{3,})\s*mermaid\s*$/i
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/
/** `- [ ] task`, any bullet and indent. */
const TASK = /^([ \t]*)[-*+]\s+\[(.)\]\s+(.*)$/
const TASK_STATUSES: Record<string, TaskStatus> = { x: 'done', X: 'done', '-': 'cancelled', '/': 'doing' }

/** A task line's level (a tab or two spaces each), status and text; null for any other line. */
export function taskOnLine(line: string): Task | null {
  const task = TASK.exec(line)
  if (!task) return null
  return {
    level: Math.floor(task[1].replace(/\t/g, '  ').length / 2),
    status: TASK_STATUSES[task[2]] || 'todo',
    text: task[3].trim()
  }
}

const CALLOUT_TONES: Record<string, CalloutTone> = {
  note: 'accent',
  info: 'accent',
  abstract: 'accent',
  summary: 'accent',
  todo: 'accent',
  question: 'accent',
  tip: 'success',
  hint: 'success',
  success: 'success',
  check: 'success',
  done: 'success',
  warning: 'warning',
  caution: 'warning',
  attention: 'warning',
  danger: 'danger',
  error: 'danger',
  failure: 'danger',
  bug: 'danger',
  quote: 'neutral',
  example: 'neutral'
}

function calloutTone(type: string): CalloutTone {
  return CALLOUT_TONES[type.toLowerCase()] || 'neutral'
}

function capitalized(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
}

/** `#` to `###` keep their level; `####` and deeper are level 4: Orca text has no smaller step. */
function headingLevel(hashes: string): HeadingLevel {
  return Math.min(hashes.length, 4) as HeadingLevel
}

/** A prose line with its note links as bold text; inline code and HTML stay as written. */
function proseLine(line: string): string {
  return mapOutsideCode(line, replaceNoteLinks)
}

/** The vault image a heading line shows before its text, in HTML; undefined when it has none. */
function headingIcon(line: string, notePath: string): string | undefined {
  const tag = (line.match(HTML_IMAGE) || [])[0]
  return tag ? vaultImage(htmlAttribute(tag, 'src') || '', notePath) : undefined
}

/** How many of `tag` a line opens, less the ones it closes. */
function tagDepth(line: string, tag: string): number {
  const opens = line.match(new RegExp(`<${tag}\\b[^>]*>`, 'gi'))?.length || 0
  const closes = line.match(new RegExp(`</${tag}\\s*>`, 'gi'))?.length || 0
  return opens - closes
}

/** A line a paragraph or list item can go on after: not a table, heading, rule or hard break. */
function isOpenProse(line: string): boolean {
  if (!line.trim() || TABLE_LINE.test(line) || HEADING.test(line)) return false
  if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) return false
  return !/( {2}|\\|<br\s*\/?>)$/i.test(line)
}

/** A line that carries the paragraph before it on, rather than starting a block of its own. */
function continuesProse(line: string): boolean {
  if (!line.trim()) return false
  return !/^\s*(?:[-*+](?:\s|$)|\d+[.)](?:\s|$)|>|\||#{1,6}(?:\s|$)|<|`{3}|~{3}|=+\s*$|\[\^|\$\$)/.test(line)
}

/**
 * The lines with each paragraph's wrapped lines joined into one: Orca's Markdown breaks the line
 * wherever the file does, so text wrapped at 80 columns would be cut short in a narrow panel.
 * Code fences stay as written.
 */
export function joinWrappedLines(lines: readonly string[]): string[] {
  const out: string[] = []
  let fence: string | null = null
  let open = false
  for (const line of lines) {
    const next = fenceAfter(line, fence)
    const inCode = fence !== null || next !== null
    fence = next
    if (inCode) {
      out.push(line)
      open = false
      continue
    }
    if (open && continuesProse(line)) out[out.length - 1] = `${out[out.length - 1]} ${line.trim()}`
    else out.push(line)
    open = isOpenProse(out[out.length - 1])
  }
  return out
}

/** A line of a paragraph: not a table, a quote, a heading, a rule or HTML. */
function isParagraphLine(line: string): boolean {
  return Boolean(line.trim()) && !/^\s*(?:>|\||#{1,6}(?:\s|$)|<|=+\s*$|-{3,}\s*$|\*{3,}\s*$|_{3,}\s*$|\[\^|\$\$)/.test(line) && !LIST_ITEM.test(line)
}

/**
 * The note body as Markdown pieces, headings and Obsidian callouts, in order. Headings are
 * their own segments so the panel can draw them with Orca's heading and space the sections.
 * Front matter and comments are dropped; code is shown as written. An image on a line of its own
 * is a segment too, its Markdown path read from `notePath`.
 */
export function noteSegments(text: string, notePath: string = ''): Segment[] {
  const body = stripComments(stripFrontMatter(text))
  const segments: Segment[] = []
  let pending: string[] = []
  let fence: string | null = null
  // The lines gathered, as written: Markdown for Orca to draw, but for the paragraphs and
  // lists that link to notes or files, which the panel draws so their links can be pressed.
  const flushMarkdown = (): void => {
    let plain: string[] = []
    const flushPlain = (): void => {
      for (const chunk of chunkMarkdown(plain.join('\n'))) {
        const images = inlineImages(chunk, notePath)
        segments.push(images.length ? { kind: 'markdown', text: chunk, images } : { kind: 'markdown', text: chunk })
      }
      plain = []
    }
    const gathered = joinWrappedLines(pending)
    let code: string | null = null
    for (let at = 0; at < gathered.length; at++) {
      const line = gathered[at]
      const after = fenceAfter(line, code)
      const inCode = code !== null || after !== null
      code = after
      if (inCode) {
        plain.push(line)
        continue
      }
      if (LIST_ITEM.test(line)) {
        // The whole list, so its items look alike: one drawn by Orca and the next by the panel would not.
        let end = at
        while (end + 1 < gathered.length && LIST_ITEM.test(gathered[end + 1])) end++
        const block = gathered.slice(at, end + 1)
        if (block.some((item) => hasVaultLinks(item, notePath))) {
          flushPlain()
          segments.push({ kind: 'list', items: block.map((item) => listLine(item, notePath)!) })
        } else plain.push(...block.map(proseLine))
        at = end
        continue
      }
      if (isParagraphLine(line) && hasVaultLinks(line, notePath)) {
        flushPlain()
        segments.push({ kind: 'rich', runs: inlineRuns(line.trim(), notePath) })
        continue
      }
      plain.push(proseLine(line))
    }
    flushPlain()
    pending = []
  }
  const lines = body.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    if (fence === null && MERMAID_FENCE.test(lines[i])) {
      const open = fenceAfter(lines[i], null)
      const block = [lines[i]]
      let closed = false
      while (i + 1 < lines.length && !closed) {
        i++
        block.push(lines[i])
        closed = fenceAfter(lines[i], open) === null
      }
      flushMarkdown()
      segments.push({ kind: 'diagram', code: block.slice(1, closed ? -1 : undefined).join('\n'), markdown: block.join('\n') })
      continue
    }
    const next = fenceAfter(lines[i], fence)
    const inCode = fence !== null || next !== null
    fence = next
    if (inCode) {
      pending.push(lines[i])
      continue
    }
    // An HTML block (a README's `<div align="center">`): what it holds is read like the rest of
    // the note, its tags dropped, and lined up as the block says. Orca's Markdown cannot do it
    // with the tags kept: it draws every image the whole width of the panel.
    const block = HTML_BLOCK_OPEN.exec(lines[i])
    if (block) {
      const held = [lines[i]]
      let depth = tagDepth(lines[i], block[1])
      let blockFence: string | null = null
      while (depth > 0 && i + 1 < lines.length) {
        i++
        held.push(lines[i])
        const after = fenceAfter(lines[i], blockFence)
        const code = blockFence !== null || after !== null
        blockFence = after
        if (!code) depth += tagDepth(lines[i], block[1])
      }
      const text = held.join('\n')
      const open = text.indexOf(block[0].trimStart()) + block[0].trimStart().length
      const close = text.toLowerCase().lastIndexOf(`</${block[1].toLowerCase()}`)
      const inner = text.slice(open, close >= open ? close : undefined)
      const align = alignOf(block[0])
      flushMarkdown()
      for (const segment of noteSegments(inner, notePath)) {
        // A block inside keeps its own alignment; only what can be lined up takes this one.
        const alignable = segment.kind === 'markdown' || segment.kind === 'heading' || segment.kind === 'image' || segment.kind === 'badges'
        segments.push(align && alignable && !('align' in segment) ? { ...segment, align } : segment)
      }
      continue
    }
    const files = fileLineLinks(lines[i], notePath)
    if (files) {
      flushMarkdown()
      const last = segments[segments.length - 1]
      if (last && last.kind === 'files') last.items.push(...files)
      else segments.push({ kind: 'files', items: files })
      continue
    }
    const badges = badgesOnLine(lines[i])
    if (badges) {
      flushMarkdown()
      const last = segments[segments.length - 1]
      if (last && last.kind === 'badges') last.items.push(...badges)
      else segments.push({ kind: 'badges', items: badges })
      continue
    }
    const image = htmlImageOnLine(lines[i], notePath) || imageOnLine(lines[i], notePath)
    if (image) {
      flushMarkdown()
      segments.push({ kind: 'image', ...image })
      continue
    }
    const line = proseLine(lines[i])
    const heading = HEADING.exec(line)
    if (heading) {
      flushMarkdown()
      const level = headingLevel(heading[1])
      const icon = headingIcon(lines[i], notePath)
      const raw = heading[2].replace(HTML_TAG, '').trim()
      segments.push({ kind: 'heading', level, text: headingText(raw), markdown: `${'#'.repeat(level)} ${raw}`, ...(icon ? { icon } : {}) })
      continue
    }
    const start = CALLOUT_START.exec(line)
    if (!start) {
      const task = taskOnLine(line)
      if (!task) {
        pending.push(lines[i])
        continue
      }
      flushMarkdown()
      const last = segments[segments.length - 1]
      if (last && last.kind === 'tasks') last.items.push(task)
      else segments.push({ kind: 'tasks', items: [task] })
      continue
    }
    flushMarkdown()
    const inner: string[] = []
    while (i + 1 < lines.length && QUOTE_LINE.test(lines[i + 1])) {
      i++
      inner.push(proseLine(lines[i].replace(QUOTE_LINE, '')))
    }
    segments.push({
      kind: 'callout',
      tone: calloutTone(start[1]),
      // A callout's title is plain text: the bold of a link would show as asterisks.
      title: headingText(start[2]) || capitalized(start[1]),
      text: joinWrappedLines(inner).join('\n')
    })
  }
  flushMarkdown()
  return segments
}
