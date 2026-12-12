/**
 * A segment of README badges.
 *
 * @module
 */
import { Badge, Image, read, Row } from 'orca'
import type { Segment } from '../../markdown/types'
import { loadBadges } from '../actions/drawings'
import { badgeSources } from '../state'
import { aligned, imageSize } from './layout'

/**
 * README badges, drawn by the worker from their addresses as one picture per row (Orca shows
 * no web image); their texts as Orca badges while it draws them or when it cannot.
 */
export function BadgesView(segment: Extract<Segment, { kind: 'badges' }>) {
  const centre = segment.align === 'center'
  const key = `${centre}\n${segment.items.map((item) => item.url).join('\n')}`
  const sources = read(badgeSources)
  if (!(key in sources)) void loadBadges(key, segment.items, centre)
  const drawing = sources[key]
  if (!drawing) {
    return aligned(
      segment.align,
      <Row gap="xs" wrap>
        {segment.items.map((item) => (item.alt ? <Badge>{item.alt}</Badge> : null))}
      </Row>
    )
  }
  return aligned(segment.align, <Image src={drawing.src} alt={segment.items.map((item) => item.alt).filter(Boolean).join(', ')} size={imageSize(drawing.width)} fit="contain" />)
}
