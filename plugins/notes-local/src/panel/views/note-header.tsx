/**
 * The head of the open note: where it is, its title, its tags and its properties.
 *
 * @module
 */
import { Badge, Box, Button, Heading, IconButton, Image, KeyValue, read, Row, Separator, set, Stack, Text } from 'orca'
import { LONG_PROPERTY_CHARS, splitTags } from '../../markdown/front-matter'
import { folderCrumbs, splitTitle } from '../../markdown/sections'
import type { Property } from '../../markdown/types'
import { showInTree } from '../actions/navigation'
import { FilesView } from '../segments/files'
import { folderName, imageSources, propertiesOpen, text, vault, type OpenNote } from '../state'
import { TagChip } from '../ui'

/**
 * The files a property links to, a row each that opens it, under the list of properties: its
 * row there holds how many they are. `named` says whose they are, when several groups follow.
 */
function FileProperty(property: Property, named: boolean) {
  return (
    <Stack gap="none">
      {named ? <Text muted size="sm">{property.label}</Text> : null}
      {FilesView({ kind: 'files', items: property.files || [] })}
    </Stack>
  )
}

/**
 * A long list's values, as badges that wrap, under the list of properties: its row there
 * holds how many they are. `named` says whose they are, when several long lists follow.
 */
function LongList(property: Property, named: boolean) {
  return (
    <Stack gap="xs">
      {named ? <Text muted size="sm">{property.label}</Text> : null}
      <Row gap="xs" wrap>
        {property.values.map((value) => (
          <Badge>{value}</Badge>
        ))}
      </Row>
    </Stack>
  )
}

/** A single text too long for a row: its name, then all of it. */
function LongText(property: Property) {
  return (
    <Stack gap="xs">
      <Text muted size="sm">{property.label}</Text>
      <Text size="sm">{property.value}</Text>
    </Stack>
  )
}

/**
 * The note's head: the folders it sits in, each opening the notes tree there; the title, the
 * opening `#` heading or the file name; the tags as badges; the other properties folded away.
 * A rule sets it apart from the note.
 */
export function NoteHeader(open: OpenNote) {
  const { title, icon, align } = splitTitle(open.segments, open.title)
  const iconSrc = icon ? read(imageSources)[icon] : null
  const { tags, others } = splitTags(open.properties)
  // A value too long for a row of the list would be cut: it is drawn under the list, whole.
  const short = others.filter((property) => !property.files && property.value.length <= LONG_PROPERTY_CHARS)
  const long = others.filter((property) => !property.files && property.value.length > LONG_PROPERTY_CHARS)
  const lists = long.filter((property) => property.values.length > 1)
  // A property that links to files (attachments): rows that open them, under the list.
  const attached = others.filter((property) => property.files)
  // The folders the note sits in; the vault itself is the icon before them.
  const folders = folderCrumbs(open.path)
  return (
    // A card, as Orca's own sidebars frame an item's details: where the note is, small and
    // muted, over its title and tags; its properties fold away under a rule.
    <Box border radius="md" background="card" paddingX="sm" paddingY="sm">
      <Stack gap="sm">
        <Stack gap="xs">
          {/* Where the note is and, at the right, its tags and the small toggle of its properties
              (not Orca's Collapsible, whose bold title made them look like more): all that matters
              less than the title, small, in one row over it. In a narrow panel they wrap. */}
          <Box direction="row" align="center" gap="sm" wrap>
            <Box grow minWidth={0}>
              {/* One folder icon for the whole path: the vault itself, which opens the tree from the top. After it, each folder a quiet button, like the ones beside it, that opens the tree there. */}
              <Row gap="none" align="center" wrap>
                <IconButton icon="folder" label={folderName(read(vault))} tooltip={folderName(read(vault))} variant="ghost" size="xs" onPress={() => showInTree('')} />
                {folders.map((crumb, index) => [
                  index > 0 ? <Text muted size="xs">›</Text> : null,
                  <Button variant="ghost" size="xs" tooltip={text('showInTree')} onPress={() => showInTree(crumb.path)}>{crumb.label}</Button>
                ])}
              </Row>
            </Box>
            {tags.length || others.length ? (
              <Row gap="xs" align="center" wrap>
                {/* A tag searches for the notes that share it: a button, at the smallest size Orca has, since its Badge cannot be pressed. */}
                {tags.map((tag) => (
                  TagChip(tag, `#${tag}`)
                ))}
                {others.length ? (
                  <Button variant="ghost" size="xs" icon={read(propertiesOpen) ? 'collapse' : 'expand'} onPress={() => set(propertiesOpen, !read(propertiesOpen))}>
                    {text('propertiesCount', { count: others.length })}
                  </Button>
                ) : null}
              </Row>
            ) : null}
          </Box>
          {/* The title, after its icon when it has one, lined up as the note's HTML says. The
              spacer starts it where the folder icon above is drawn, 6 pixels inside its button. */}
          <Box direction="row">
            {align ? null : <Box width={6} shrink={false} />}
            <Box grow minWidth={0}>
              <Row gap="sm" align="center" justify={align === 'center' ? 'center' : align === 'right' ? 'end' : 'start'}>
                {iconSrc ? <Image src={iconSrc} alt="" size="xs" fit="contain" rounded /> : null}
                <Heading level={1}>{title}</Heading>
              </Row>
            </Box>
          </Box>
        </Stack>
        {others.length && read(propertiesOpen) ? <Separator /> : null}
      {others.length && read(propertiesOpen) ? (
          <Stack gap="sm">
            {/* A long list, or a list of files, keeps its row, last in the list and spaced and lined up like the rest: how many values it has; the values go right under. */}
            {short.length || lists.length || attached.length ? (
              <KeyValue
                label={text('properties')}
                items={[
                  ...short.map(({ label, value }) => ({ label, value })),
                  ...lists.map(({ label, values }) => ({ label, value: String(values.length) })),
                  ...attached.map(({ label, files }) => ({ label, value: String((files || []).length) }))
                ]}
              />
            ) : null}
            {lists.map((property) => LongList(property, lists.length + attached.length > 1))}
            {attached.map((property) => FileProperty(property, lists.length + attached.length > 1))}
            {long.filter((property) => property.values.length <= 1).map(LongText)}
          </Stack>
      ) : null}
      </Stack>
    </Box>
  )
}
