// Namespace-agnostic XML helpers shared by the PowerPoint, Word and Excel readers.
import type { Zip } from './zip'

export const parseXml = (text: string): Document => new DOMParser().parseFromString(text, 'application/xml')

export const kid = (el: Element | null | undefined, name: string): Element | null => {
  if (!el) return null
  for (const c of Array.from(el.children)) if (c.localName === name) return c
  return null
}

export const kids = (el: Element | null | undefined, name: string): Element[] =>
  el ? Array.from(el.children).filter((c) => c.localName === name) : []

export const path = (el: Element | null | undefined, ...names: string[]): Element | null => {
  let cur = el ?? null
  for (const n of names) cur = kid(cur, n)
  return cur
}

export const desc = (el: Element | Document | null | undefined, name: string): Element | null =>
  el ? (el.getElementsByTagNameNS('*', name)[0] ?? null) : null

export const descs = (el: Element | Document | null | undefined, name: string): Element[] =>
  el ? Array.from(el.getElementsByTagNameNS('*', name)) : []

/** Attribute by local name, so `r:embed` and `embed` both match. */
export const attr = (el: Element | null | undefined, name: string): string | null => {
  if (!el) return null
  for (const a of Array.from(el.attributes)) if (a.localName === name) return a.value
  return null
}

/** The relationship id. `sldId` carries a plain `id` as well as `r:id`, so only a namespaced one counts. */
export const relId = (el: Element | null | undefined): string | null => {
  if (!el) return null
  for (const a of Array.from(el.attributes)) if (a.localName === 'id' && a.namespaceURI) return a.value
  return null
}

export const num = (el: Element | null | undefined, name: string): number | null => {
  const v = attr(el, name)
  if (v === null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export type Rel = { type: string; target: string; external: boolean }

const normalize = (base: string, target: string): string => {
  if (target.startsWith('/')) return target.slice(1)
  const parts = base.split('/').slice(0, -1)
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop()
    else if (seg !== '.') parts.push(seg)
  }
  return parts.join('/')
}

export async function readRels(zip: Zip, partPath: string): Promise<Map<string, Rel>> {
  const out = new Map<string, Rel>()
  const dir = partPath.split('/').slice(0, -1).join('/')
  const file = partPath.split('/').pop()
  const relPath = `${dir ? `${dir}/` : ''}_rels/${file}.rels`
  if (!zip.has(relPath)) return out
  const doc = parseXml(await zip.text(relPath))
  for (const r of Array.from(doc.documentElement.children)) {
    const external = attr(r, 'TargetMode') === 'External'
    const target = attr(r, 'Target') ?? ''
    out.set(attr(r, 'Id') ?? '', {
      type: (attr(r, 'Type') ?? '').split('/').pop() ?? '',
      target: external ? target : normalize(partPath, target),
      external
    })
  }
  return out
}

export const relByType = (rels: Map<string, Rel>, type: string): Rel | undefined =>
  [...rels.values()].find((r) => r.type === type)

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  tif: 'image/tiff',
  tiff: 'image/tiff'
}

/** A URL for an image part, or null for formats a browser cannot draw (EMF, WMF). */
export async function imageUrl(zip: Zip, part: string, cache: Map<string, string>): Promise<string | null> {
  const hit = cache.get(part)
  if (hit) return hit
  if (!zip.has(part)) return null
  const mime = MIME[part.split('.').pop()?.toLowerCase() ?? '']
  // SVG stays out on purpose: an image part must never be able to carry script.
  if (!mime || mime === 'image/svg+xml') return null
  const bytes = await zip.bytes(part)
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }))
  cache.set(part, url)
  return url
}
