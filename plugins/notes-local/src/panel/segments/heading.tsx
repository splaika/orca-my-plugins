/**
 * A heading segment, with the line in its section's color.
 *
 * @module
 */
import { Box, env, Heading, Image, Markdown, read, Row, Text } from 'orca'
import { sectionColor } from '../../markdown/sections'
import type { Segment } from '../../markdown/types'
import { ruleSources, sectionStyle, swatchSources } from '../state'
import { alignedMarkdown } from './layout'

/** The colored surfaces of Orca a section's tint takes, in turn. */
const TINTS = ['accent', 'success', 'warning'] as const

/**
 * A heading, drawn by the Markdown viewer (its sizes read best), with room around it; a `##`
 * section also opens with a rule, so each section stands apart from the one before.
 */
export function HeadingView(segment: Extract<Segment, { kind: 'heading' }>, section: number) {
  if (segment.level === 1) return <Markdown content={alignedMarkdown(segment.markdown, segment.align)} />
  const color = sectionColor(section, env.theme.colorScheme === 'light' ? 'light' : 'dark')
  // With the lines turned off, the headings keep their room and the band, in no color.
  const style = read(sectionStyle)
  const lines = style === 'line'
  // A tint can only be one of Orca's own colored surfaces, which follow the theme and keep the
  // text readable: one per section in turn. Danger is left out, since it reads as an error.
  const tint = style === 'tint' ? TINTS[section % TINTS.length] : undefined
  // Subsections carry their section's color as a line under them, as long as their text, so
  // they stand apart from the lists around them and still read as its. The text is Orca's own,
  // in the font Orca is set to, and nothing measures it: a box in a row is as wide as what it
  // holds, the heading, and the line fills that box. The line is one pixel of the color,
  // stretched; its box is 3 pixels tall and Orca's Image clips to it, round at the ends.
  if (segment.level === 3 || segment.level === 4) {
    const swatch = lines ? read(swatchSources)[color] : undefined
    if (tint) {
      // Quieter than the section's band: the same tint, only behind the subheading's text.
      return (
        <Box paddingY={segment.level === 3 ? 'sm' : 'xs'}>
          <Row justify={segment.align === 'center' ? 'center' : segment.align === 'right' ? 'end' : 'start'}>
            <Box background={tint} radius="sm" paddingX="xs">
              {segment.level === 3 ? <Heading level={3}>{segment.text}</Heading> : <Text size="sm" weight="semibold">{segment.text}</Text>}
            </Box>
          </Row>
        </Box>
      )
    }
    return (
      <Box paddingY={segment.level === 3 ? 'sm' : 'xs'}>
        <Row justify={segment.align === 'center' ? 'center' : segment.align === 'right' ? 'end' : 'start'}>
          <Box gap="xs">
            {segment.level === 3 ? <Heading level={3}>{segment.text}</Heading> : <Text size="sm" weight="semibold">{segment.text}</Text>}
            {swatch ? (
              <Box height={segment.level === 3 ? 3 : 2}>
                <Image src={swatch} alt="" size="full" fit="cover" rounded />
              </Box>
            ) : null}
          </Box>
        </Row>
      </Box>
    )
  }
  // A `##` section opens on a band, with clear room after the section before; inside the band,
  // under the title, a line in the section's own color: Orca's tones are four, so they would
  // repeat from the fifth section on. Orca's Heading carries no margins of its own, so the
  // band's padding spaces the title.
  const rule = lines ? read(ruleSources)[color] : undefined
  return (
    <Box paddingY="lg">
      {/* The line is the band's own bottom edge: no padding around it, and it is drawn with the band's round corners. */}
      <Box background={tint ?? 'muted'} radius="md">
        <Box paddingX="sm">
          <Box height={6} />
          <Row align="center" justify={segment.align === 'center' ? 'center' : segment.align === 'right' ? 'end' : 'start'}>
            <Heading level={2}>{segment.text}</Heading>
          </Row>
          <Box height={rule ? 4 : 6} />
        </Box>
        {rule ? <Image src={rule} alt="" size="full" fit="contain" /> : null}
      </Box>
    </Box>
  )
}
