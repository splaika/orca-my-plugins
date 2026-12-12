/**
 * A segment of runs: text with its links to notes and files as buttons.
 *
 * @module
 */
import { Box, Button, Code, Link, read, Row, Stack, Text } from 'orca'
import type { Inline, Segment } from '../../markdown/types'
import { followLink, openFile } from '../actions/note'
import { guarded, note, text, type ResolvedLink } from '../state'
import { TASK_BOX_WIDTH } from './layout'

/** Text and web links in a row, as one piece of text: what sits between two link boxes. */
function TextPiece(runs: readonly Inline[]) {
  return (
    <Text>
      {runs.map((run) => {
        if (run.kind === 'link') return <Link href={run.href}>{run.text}</Link>
        if (run.kind !== 'text') return run.text
        return run.code ? <Code>{run.text}</Code> : run.bold ? <Text weight="semibold">{run.text}</Text> : run.text
      })}
    </Text>
  )
}

/**
 * A line that links to notes or files of the vault, drawn by the panel: in Orca's Markdown
 * such a link is text that does nothing. Each link is a small box with its icon, as the
 * note's links are drawn elsewhere, which opens the note or the file; the text around them
 * flows in the same row. A link to nothing in the vault is drawn, but cannot be pressed.
 */
export function Runs(runs: readonly Inline[]) {
  const open = read(note)
  const find = (links: readonly ResolvedLink[] | undefined, target: string): ResolvedLink | undefined => links?.find((link) => link.target.toLowerCase() === target.toLowerCase())
  const pieces: ReturnType<typeof Text>[] = []
  let between: Inline[] = []
  const flush = (): void => {
    // The row spaces its pieces: the text's own spaces at its ends would double the room.
    const trimmed = between.map((run, index) => {
      if (run.kind !== 'text' || run.code) return run
      const text = index === 0 ? run.text.trimStart() : run.text
      return { ...run, text: index === between.length - 1 ? text.trimEnd() : text }
    })
    const shown = trimmed.filter((run) => run.text)
    if (shown.length) pieces.push(TextPiece(shown))
    between = []
  }
  for (const run of runs) {
    if (run.kind !== 'note' && run.kind !== 'file') {
      between.push(run)
      continue
    }
    flush()
    const link = run.kind === 'note' ? find(open?.links, run.target) : find(open?.files, run.target)
    const missing = !link || link.path === null
    pieces.push(
      <Button
        size="xs"
        variant="outline"
        icon={run.kind === 'note' ? 'link' : 'file'}
        disabled={missing}
        tooltip={missing ? text(run.kind === 'note' ? 'linkMissing' : 'fileMissing') : link.path || link.target}
        onPress={() => guarded(async () => (link ? (run.kind === 'note' ? followLink(link) : openFile(link)) : undefined))}
      >
        {run.text}
      </Button>
    )
  }
  flush()
  return (
    <Row gap="xs" align="center" wrap>
      {pieces}
    </Row>
  )
}

/**
 * A list whose items link to notes or files: the bullet or number in a column as wide as a
 * Markdown list's, the text beside it, nested items one column further in.
 */
export function ListView(segment: Extract<Segment, { kind: 'list' }>) {
  return (
    <Stack gap="xs">
      {segment.items.map((item) => (
        <Box direction="row" align="start">
          {item.level ? <Box width={item.level * TASK_BOX_WIDTH} shrink={false} /> : null}
          <Box width={TASK_BOX_WIDTH} shrink={false} align="center">
            <Text muted={item.marker !== '•'}>{item.marker}</Text>
          </Box>
          <Box grow>{Runs(item.runs)}</Box>
        </Box>
      ))}
    </Stack>
  )
}
