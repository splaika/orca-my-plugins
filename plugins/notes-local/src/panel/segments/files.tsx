/**
 * A segment of the files a note links to or attaches, and the rows of its links.
 *
 * @module
 */
import { List, ListItem, read } from 'orca'
import type { Segment } from '../../markdown/types'
import { followLink, openFile } from '../actions/note'
import { guarded, note, text, type ResolvedLink } from '../state'

/** A link of the note as a row; a link to no note is drawn, but cannot be pressed. */
export function LinkItem(link: ResolvedLink) {
  const missing = link.path === null
  return (
    <ListItem title={link.label} description={missing ? text('linkMissing') : link.path || link.target} icon="link" disabled={missing} onPress={() => guarded(() => followLink(link))} />
  )
}

/** A file the note links to, as a row that opens it in the system's app; one not in the vault cannot be pressed. */
export function FileItem(link: ResolvedLink) {
  const missing = link.path === null
  // The path only when it says more than the name: a file in a folder.
  const path = link.path || link.target
  const description = missing ? text('fileMissing') : path.includes('/') ? path : undefined
  return <ListItem title={link.label} description={description} icon="file" disabled={missing} onPress={() => guarded(() => openFile(link))} />
}

/** Files on lines of their own, as rows where the note has them: pressing one opens it. */
export function FilesView(segment: Extract<Segment, { kind: 'files' }>) {
  const placed = read(note)?.placed || []
  const resolved = segment.items.map((item, index) => placed.find((link) => link.target === item.target) || { ...item, key: index })
  return <List label={text('files')}>{resolved.map(FileItem)}</List>
}
