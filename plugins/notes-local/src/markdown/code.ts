/**
 * Code fences, inline code and Obsidian comments: where a note's text is not prose.
 *
 * No imports but the files beside it: the panel loads it, and panels cannot reach Node.
 *
 * @module
 */

const INLINE_CODE = /(`+)[\s\S]*?\1/g

const FENCE = /^\s*(`{3,}|~{3,})(.*)$/

/**
 * The open code fence after `line`, given the one open before it (null outside code). A fence
 * closes only with the same character, at least as many times, and nothing after it.
 */
export function fenceAfter(line: string, open: string | null): string | null {
  const match = FENCE.exec(line)
  if (!match) return open
  const marker = match[1]
  if (open === null) return marker
  const closes = marker[0] === open[0] && marker.length >= open.length && match[2].trim() === ''
  return closes ? null : open
}

/** The text without Obsidian's `%% comments %%`, inline or over several lines; code keeps them. */
export function stripComments(text: string): string {
  const kept: string[] = []
  let fence: string | null = null
  let inComment = false
  for (const line of text.split('\n')) {
    if (!inComment) {
      const next = fenceAfter(line, fence)
      if (fence !== null || next !== null) {
        kept.push(line)
        fence = next
        continue
      }
    }
    if (!inComment && !line.includes('%%')) {
      kept.push(line)
      continue
    }
    const parts = line.split('%%')
    let out = ''
    parts.forEach((part, index) => {
      if (index > 0) inComment = !inComment
      if (!inComment) out += part
    })
    // A line that was only a comment goes, rather than leaving a blank line behind.
    if (out.trim() || (!line.trim() && !inComment)) kept.push(out)
  }
  return kept.join('\n')
}

/** Runs `change` over the parts of a line that are not inline code, and joins them back. */
export function mapOutsideCode(line: string, change: (prose: string) => string): string {
  let out = ''
  let last = 0
  for (const match of line.matchAll(INLINE_CODE)) {
    out += change(line.slice(last, match.index)) + match[0]
    last = (match.index || 0) + match[0].length
  }
  return out + change(line.slice(last))
}

/** Every line's prose, code fences and inline code left out: where links and marks count. */
export function eachProse(text: string, visit: (prose: string) => void): void {
  let fence: string | null = null
  for (const line of text.split(/\r?\n/)) {
    const next = fenceAfter(line, fence)
    const inCode = fence !== null || next !== null
    fence = next
    if (!inCode) mapOutsideCode(line, (prose) => (visit(prose), prose))
  }
}
