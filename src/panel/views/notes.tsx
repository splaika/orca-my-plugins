/**
 * The notes view: the vault's tree and its filter.
 *
 * @module
 */
import { Box, EmptyState, IconButton, Input, read, set, Spinner, Stack, Text, Toolbar, Tree, type TreeItem } from 'orca'
import { openNote } from '../actions/note'
import { expanded, filterFolded, guarded, lastNote, problem, text, tree, treeFilter, treeLimit, truncated } from '../state'

/** The notes of a tree, folders left out. */
export function countNotes(items: readonly TreeItem[]): number {
  return items.reduce((sum, item) => sum + (item.children ? countNotes(item.children) : item.key.toLowerCase().endsWith('.md') ? 1 : 0), 0)
}

/**
 * The tree narrowed to the entries whose name holds `words`, with the folders on the way to
 * them; a folder whose name holds them keeps all it has.
 */
function filterTree(items: readonly TreeItem[], words: string): TreeItem[] {
  const wanted = words.trim().toLocaleLowerCase()
  if (!wanted) return [...items]
  const kept: TreeItem[] = []
  for (const item of items) {
    if (item.label.toLocaleLowerCase().includes(wanted)) kept.push(item)
    else if (item.children) {
      const children = filterTree(item.children, wanted)
      if (children.length) kept.push({ ...item, children })
    }
  }
  return kept
}

function folderKeys(items: readonly TreeItem[]): string[] {
  return items.flatMap((item) => (item.children ? [item.key, ...folderKeys(item.children)] : []))
}

/** The tree with, beside each folder, how many notes it holds. */
function withCounts(items: readonly TreeItem[]): TreeItem[] {
  return items.map((item) => (item.children ? { ...item, description: String(countNotes(item.children)), children: withCounts(item.children) } : item))
}

/** The items, every level counted, that Orca draws in one Tree; past them it draws none. */
export const TREE_ROWS = 2000

/**
 * What the Tree is given: the rows of the open folders only, each closed folder one row that
 * loads its own when it opens, so a vault of any size stays under TREE_ROWS. Every row of a level
 * drawn is kept before a folder of it opens; a folder whose rows no longer fit stays closed, and
 * `full` says so.
 */
export function visibleTree(items: readonly TreeItem[], open: readonly string[]): { items: TreeItem[]; open: string[]; full: boolean } {
  const wanted = new Set(open)
  const opened: string[] = []
  let left = TREE_ROWS
  let full = false
  const level = (list: readonly TreeItem[]): TreeItem[] => {
    const rows = list.slice(0, left)
    if (rows.length < list.length) full = true
    left -= rows.length
    return rows.map((item) => {
      if (!item.children) return item
      const { children, ...folder } = item
      if (!wanted.has(item.key)) return { ...folder, hasChildren: true }
      if (children.length > left) {
        full = true
        return { ...folder, hasChildren: true }
      }
      opened.push(item.key)
      return { ...folder, children: level(children) }
    })
  }
  return { items: level(items), open: opened, full }
}

export function NotesView() {
  const items = read(tree)
  if (items === null) return <Spinner label={text('readingVault')} />
  // After a failed read the error says what happened: "no notes" would mislead.
  if (items.length === 0 && read(problem)) return null
  if (items.length === 0) return <EmptyState icon="file-text" title={text('noNotesTitle')} description={text('noNotesDescription')} />
  const filter = read(treeFilter)
  const shown = filterTree(items, filter)
  const folders = folderKeys(items)
  const filtering = Boolean(filter.trim())
  // While filtering, every folder on the way to a match is open, but for the ones the person folded.
  const drawn = visibleTree(withCounts(shown), filtering ? folderKeys(shown).filter((key) => !read(filterFolded).includes(key)) : read(expanded))
  return (
    <Stack gap="sm">
      {/* The filter and, beside it, the tree's two actions: unfold and fold every folder. */}
      <Box direction="row" align="center" gap="xs">
        <Box grow minWidth={0}>
          <Input
            label={text('filterNotes')}
            labelHidden
            type="search"
            placeholder={text('filterNotes')}
            value={filter}
            onChange={(value) => {
              set(treeFilter, value)
              set(filterFolded, [])
            }}
          />
        </Box>
        {/* Orca's Input takes no icon inside it: the funnel sits after it, as the magnifier after the search box. Dimmed with nothing typed; with a filter, pressing it shows every match again, the folders folded since unfolded. */}
        <IconButton icon="filter" label={text('filterNotes')} tooltip={text('filterNotes')} variant="ghost" size="xs" disabled={!filtering} onPress={() => set(filterFolded, [])} />
        {folders.length ? (
          <Toolbar label={text('treeActions')} gap="none">
            {/* Filtering, they fold and unfold what the filter shows, and leave the tree's own folding as it was. */}
            <IconButton icon="expand" label={text('expandAll')} tooltip={text('expandAll')} variant="ghost" size="xs" onPress={() => (filtering ? set(filterFolded, []) : set(expanded, folders))} />
            <IconButton icon="collapse" label={text('collapseAll')} tooltip={text('collapseAll')} variant="ghost" size="xs" onPress={() => (filtering ? set(filterFolded, folderKeys(shown)) : set(expanded, []))} />
          </Toolbar>
        ) : null}
      </Box>
      {shown.length === 0 ? (
        <Text muted size="sm">{text('noMatches')}</Text>
      ) : (
        <Tree
          label={text('notesTree')}
          items={drawn.items}
          selected={read(lastNote) || undefined}
          expanded={drawn.open}
          maxHeight="none"
          onToggle={({ key, expanded: open }) => {
            if (filtering) set(filterFolded, open ? read(filterFolded).filter((k) => k !== key) : [...read(filterFolded), key])
            else set(expanded, open ? [...read(expanded), key] : read(expanded).filter((k) => k !== key))
          }}
          onSelect={({ key }) => {
            if (key.toLowerCase().endsWith('.md')) void guarded(() => openNote(key))
          }}
        />
      )}
      {shown.length && drawn.full ? <Text muted size="xs">{text('treeFull')}</Text> : null}
      {read(truncated) ? <Text muted size="xs">{text('truncated', { count: read(treeLimit) })}</Text> : null}
    </Stack>
  )
}
