/**
 * One segment of a note, drawn by the module of its kind.
 *
 * A new kind of segment is a new file beside this one and a line here.
 *
 * @module
 */
import { Callout, Markdown } from 'orca'
import type { Segment } from '../../markdown/types'
import { BadgesView } from './badges'
import { DiagramView } from './diagram'
import { FilesView } from './files'
import { HeadingView } from './heading'
import { ImageView } from './image'
import { MarkdownView } from './markdown'
import { ListView, Runs } from './runs'
import { TasksView } from './tasks'

export function SegmentView(segment: Segment, section: number) {
  if (segment.kind === 'rich') return Runs(segment.runs)
  if (segment.kind === 'list') return ListView(segment)
  if (segment.kind === 'markdown') return MarkdownView(segment)
  if (segment.kind === 'badges') return BadgesView(segment)
  if (segment.kind === 'files') return FilesView(segment)
  if (segment.kind === 'image') return ImageView(segment)
  if (segment.kind === 'diagram') return DiagramView(segment)
  if (segment.kind === 'tasks') return TasksView(segment)
  if (segment.kind === 'heading') return HeadingView(segment, section)
  return (
    <Callout tone={segment.tone} title={segment.title}>
      <Markdown content={segment.text} />
    </Callout>
  )
}
