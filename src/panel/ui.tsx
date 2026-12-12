/**
 * The blocks more than one view draws.
 *
 * @module
 */
import { Box, Button, env, Text } from 'orca'
import { searchTag } from './actions/search'
import { guarded, text } from './state'

/**
 * A tag as a small pill that searches for the notes sharing it: a tinted box, lower than a
 * button, with a button in it for the press. Orca's Badge cannot be pressed, its Link is
 * underlined under the pointer, and its smallest button is taller than the text beside it:
 * the box sets the pill's height and the button, a little taller, is centred over it.
 */
export function TagChip(tag: string, label: string) {
  return (
    <Box background="accent" radius="full" height={18} direction="row" align="center">
      <Button variant="ghost" size="xs" tooltip={text('searchTag', { tag })} onPress={() => guarded(() => searchTag(tag))}>{label}</Button>
    </Box>
  )
}

/**
 * A section's head the way Orca's own sidebars draw it (CHANGES 1, COMMITS 40): its name in
 * small capitals, muted, and how many it holds beside it.
 */
export function SectionHeader(title: string, count?: number) {
  return (
    <Box direction="row" align="center" gap="xs" paddingY="xs">
      <Text muted size="xs" weight="semibold">{title.toLocaleUpperCase(env.locale)}</Text>
      {count === undefined ? null : <Text muted size="xs">{String(count)}</Text>}
    </Box>
  )
}
