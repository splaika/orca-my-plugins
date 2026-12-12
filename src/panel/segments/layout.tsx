/**
 * How the segments of a note line up: alignment, image sizes, the bullet column.
 *
 * @module
 */
import { Row, type Text } from 'orca'
import type { Align } from '../../markdown/types'

/** Lined up as its HTML block says: centred or to the right; as it was when it says nothing. */
export function aligned(align: Align | undefined, node: ReturnType<typeof Text>) {
  if (!align) return node
  return <Row justify={align === 'center' ? 'center' : 'end'}>{node}</Row>
}

/** Markdown lined up as its HTML block says: Orca's Markdown keeps a `<div align>`. */
export function alignedMarkdown(content: string, align: Align | undefined): string {
  return align ? `<div align="${align}">\n\n${content}\n\n</div>` : content
}

/**
 * Orca's image size closest to a width in CSS pixels (xs 48, sm 96, md 160, lg 256); the whole
 * panel when there is none or it is wider.
 */
export function imageSize(width: number | undefined): 'xs' | 'sm' | 'md' | 'lg' | 'full' {
  if (!width) return 'full'
  if (width <= 64) return 'xs'
  if (width <= 120) return 'sm'
  if (width <= 200) return 'md'
  if (width <= 320) return 'lg'
  return 'full'
}

/** As wide as the bullet column of Orca's Markdown lists, so a task's text lines up with theirs. */
export const TASK_BOX_WIDTH = 22
