/**
 * A segment of one image of the vault.
 *
 * @module
 */
import { Image, read, Skeleton, Text } from 'orca'
import type { Segment } from '../../markdown/types'
import { imageSources, text } from '../state'
import { aligned, imageSize } from './layout'

/** An image of the vault: a placeholder while the worker copies it, its name when it cannot. */
export function ImageView(segment: Extract<Segment, { kind: 'image' }>) {
  const src = read(imageSources)[segment.target]
  if (src === undefined) return <Skeleton shape="block" label={text('loadingImage')} />
  if (src === null) return aligned(segment.align, <Text muted size="sm">{`(${segment.alt})`}</Text>)
  return aligned(segment.align, <Image src={src} alt={segment.alt} size={imageSize(segment.width)} fit="contain" rounded />)
}
