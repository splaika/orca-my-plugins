/**
 * The search view: the box, the vault's tags, the notes read last and the hits by folder.
 *
 * @module
 */
import { Badge, Box, Button, EmptyState, env, IconButton, Input, List, ListItem, read, Row, set, Stack, Text, Toolbar } from 'orca'
import { plainSnippet } from '../../markdown/plain'
import type { NoteFile } from '../../protocol'
import { openNote } from '../actions/note'
import { loadTags, search, searchSoon } from '../actions/search'
import { foldedGroups, folderName, guarded, note, query, recent, results, resultsTruncated, tagOrder, text, vault, vaultTags } from '../state'
import { SectionHeader, TagChip } from '../ui'

/** The folder a note sits in, for a search hit; the vault's name for a note at its root. */
function folderOf(path: string): string {
  return path.split('/').slice(0, -1).join(' / ') || folderName(read(vault))
}

/** The search hits by the folder they sit in, folders in the order their first hit came. */
function byFolder(hits: readonly NoteFile[]): { folder: string; hits: NoteFile[] }[] {
  const groups = new Map<string, NoteFile[]>()
  for (const hit of hits) {
    const folder = folderOf(hit.path)
    groups.set(folder, [...(groups.get(folder) || []), hit])
  }
  return [...groups].map(([folder, list]) => ({ folder, hits: list }))
}

/** A group's head, as Orca's own lists have it: a band the whole width, its name and, at the right, how many it holds. */
function GroupHeader(name: string, count: number, folded: boolean) {
  const toggle = (): void => set(foldedGroups, folded ? read(foldedGroups).filter((group) => group !== name) : [...read(foldedGroups), name])
  return (
    <Box direction="row" align="center" gap="xs" background="muted" radius="md" paddingX="xs" paddingY="xs">
      <IconButton icon={folded ? 'expand' : 'collapse'} label={text(folded ? 'unfoldGroup' : 'foldGroup', { name })} variant="ghost" size="xs" onPress={toggle} />
      <Box grow minWidth={0}>
        <Text size="sm" weight="semibold" truncate>{name}</Text>
      </Box>
      <Badge>{String(count)}</Badge>
    </Box>
  )
}

/** The notes read last, the open one left out: where a search often starts. */
function recentNotes(): string[] {
  const open = read(note)?.path
  return read(recent).filter((path) => path !== open).slice(0, 5)
}

/**
 * The vault's tags to pick from, so one can be found among many: all of them in a box that
 * scrolls on its own, so many tags do not push the rest of the view away. As the person types,
 * only those that hold what is typed, with or without its `#`. The most used first, or from A
 * to Z under their initials, as the person chooses.
 */
function TagPicker(tags: readonly { tag: string; count: number }[], typed: string) {
  const wanted = typed.trim().toLowerCase().replace(/^#/, '')
  const matching = wanted ? tags.filter(({ tag }) => tag.includes(wanted)) : tags
  if (!matching.length) return null
  const order = read(tagOrder)
  const chip = ({ tag, count }: { tag: string; count: number }) => TagChip(tag, `#${tag} · ${count}`)
  // From A to Z, a row per initial: the letter, then its tags.
  const initials = new Map<string, { tag: string; count: number }[]>()
  for (const item of [...matching].sort((a, b) => a.tag.localeCompare(b.tag))) {
    const initial = (item.tag[0] || '').toLocaleUpperCase(env.locale)
    initials.set(initial, [...(initials.get(initial) || []), item])
  }
  const choice = (value: 'used' | 'az', label: string) => (
    <Button variant={order === value ? 'solid' : 'ghost'} tone="neutral" size="xs" onPress={() => set(tagOrder, value)}>{label}</Button>
  )
  return (
    <Stack gap="xs">
      <Box direction="row" align="center" gap="xs">
        <Box grow>{SectionHeader(text('tags'), matching.length)}</Box>
        <Toolbar label={text('tagOrder')} gap="none">
          {choice('used', text('topTags'))}
          {choice('az', text('azTags'))}
        </Toolbar>
      </Box>
      <Box border radius="md" padding="sm" maxHeight={176} scroll="y">
        {order === 'used' ? (
          <Row gap="xs" wrap>{matching.map(chip)}</Row>
        ) : (
          <Stack gap="xs">
            {[...initials].map(([initial, items]) => (
              <Box direction="row" align="start" gap="sm">
                <Box width={14} shrink={false}>
                  <Text muted size="xs" weight="semibold">{initial}</Text>
                </Box>
                <Box grow minWidth={0}>
                  <Row gap="xs" wrap>{items.map(chip)}</Row>
                </Box>
              </Box>
            ))}
          </Stack>
        )}
      </Box>
    </Stack>
  )
}

export function SearchView() {
  const found = read(results)
  const tags = read(vaultTags)
  void loadTags()
  const typed = read(query)
  const picker = tags && tags.length ? TagPicker(tags, typed) : null
  const shownRecent = found === null ? recentNotes() : []
  return (
    <Stack gap="sm">
      {/* Orca's Input takes no icon inside it: the magnifier is a button after it, which searches at once. */}
      <Box direction="row" align="center" gap="xs">
        <Box grow minWidth={0}>
          <Input label={text('searchLabel')} labelHidden type="search" placeholder={text('searchPlaceholder')} value={read(query)} onChange={searchSoon} onSubmit={(value) => guarded(() => search(value))} />
        </Box>
        <IconButton icon="search" label={text('searchNow')} tooltip={text('searchNow')} variant="ghost" size="xs" disabled={!read(query).trim()} onPress={() => guarded(() => search(read(query)))} />
      </Box>
      {found === null ? (
        // Nothing asked yet: the vault's tags and the notes read last, to start from.
        <Stack gap="md">
          {picker}
          {shownRecent.length ? (
            <Stack gap="xs">
              <Box direction="row" align="center" gap="xs">
                <Box grow>{SectionHeader(text('recent'), shownRecent.length)}</Box>
                <IconButton icon="delete" label={text('clearRecent')} tooltip={text('clearRecent')} variant="ghost" size="xs" onPress={() => set(recent, [])} />
              </Box>
              <List label={text('recent')}>
                {shownRecent.map((path) => (
                  <ListItem title={(path.split('/').pop() || path).replace(/\.md$/i, '')} description={folderOf(path)} icon="file-text" onPress={() => guarded(() => openNote(path))} />
                ))}
              </List>
            </Stack>
          ) : null}
          {picker || shownRecent.length ? null : <Text muted size="sm">{text('searchHint')}</Text>}
        </Stack>
      ) : found.length === 0 ? (
        <Stack gap="md">
          {picker}
          <EmptyState icon="search" title={text('noResults')} description={text('searchHint')} />
        </Stack>
      ) : (
        <Stack gap="sm">
          {/* The tags that hold what was typed, over the notes that do: a tag is one press away. */}
          {picker}
          <Box direction="row" align="center" gap="xs">
            <Box grow>{SectionHeader(text('results'), found.length)}</Box>
            <Toolbar label={text('treeActions')} gap="none">
              <IconButton icon="expand" label={text('expandAll')} tooltip={text('expandAll')} variant="ghost" size="xs" onPress={() => set(foldedGroups, [])} />
              <IconButton icon="collapse" label={text('collapseAll')} tooltip={text('collapseAll')} variant="ghost" size="xs" onPress={() => set(foldedGroups, byFolder(found).map((group) => group.folder))} />
            </Toolbar>
          </Box>
          {/* By folder, each under its band, which folds it: the hit's name and, under it, the text around the match. */}
          {byFolder(found).map((group) => {
            const folded = read(foldedGroups).includes(group.folder)
            return (
              <Stack gap="xs">
                {GroupHeader(group.folder, group.hits.length, folded)}
                {folded ? null : (
                  <List label={group.folder}>
                    {group.hits.map((hit) => (
                      <ListItem title={hit.name} description={hit.snippet ? plainSnippet(hit.snippet) : undefined} icon="file-text" onPress={() => guarded(() => openNote(hit.path))} />
                    ))}
                  </List>
                )}
              </Stack>
            )
          })}
        </Stack>
      )}
      {found && read(resultsTruncated) ? <Text muted size="xs">{text('searchTruncated', { count: found.length })}</Text> : null}
    </Stack>
  )
}
