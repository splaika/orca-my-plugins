/**
 * A segment of a Mermaid diagram, drawn by the worker.
 *
 * @module
 */
import { env, Image, Markdown, read, Skeleton } from 'orca'
import type { Segment } from '../../markdown/types'
import { loadDiagram } from '../actions/drawings'
import { diagramSources, text } from '../state'
import { aligned, imageSize } from './layout'

/**
 * A Mermaid diagram drawn in the colors of Orca's theme (a switch draws it again); as code
 * while the worker draws it and when it cannot, such as a kind other than a flowchart.
 */
export function DiagramView(segment: Extract<Segment, { kind: 'diagram' }>) {
  const scheme = env.theme.colorScheme === 'light' ? 'light' : 'dark'
  const key = `${scheme}\n${segment.code}`
  const sources = read(diagramSources)
  if (!(key in sources)) {
    void loadDiagram(key, segment.code, scheme)
    return <Skeleton shape="block" label={text('loadingImage')} />
  }
  const drawing = sources[key]
  if (!drawing) return <Markdown content={segment.markdown} />
  return aligned('center', <Image src={drawing.src} alt={segment.code.split('\n')[0]} size={imageSize(drawing.width)} fit="contain" />)
}
