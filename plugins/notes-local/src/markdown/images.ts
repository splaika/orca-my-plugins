/**
 * The images of a note: on a line of their own, inside its text, and a README's badges.
 *
 * No imports but the files beside it: the panel loads it, and panels cannot reach Node.
 *
 * @module
 */
import { fenceAfter, mapOutsideCode } from './code'
import { HTML_IMAGE, INLINE_WRAPPER, htmlAttribute } from './html'
import { isImageName, joinNotePath, safeDecode } from './paths'
import type { BadgeImage, InlineImage } from './types'

/** The width an image asks for, in pixels: `300`, `300px` or `300x200`; undefined otherwise. */
function widthOf(text: string | undefined): number | undefined {
  const match = /^\s*(\d+)(?:x\d+)?(?:px)?\s*$/.exec(text || '')
  return match ? Number(match[1]) : undefined
}

function withWidth<T extends object>(image: T, width: number | undefined): T & { width?: number } {
  return width ? { ...image, width } : image
}

const IMAGE_EMBED_LINE = /^\s*!\[\[([^\]|#]+)(?:\|([^\]]*))?\]\]\s*$/
const IMAGE_MARKDOWN_LINE = /^\s*!\[([^\]]*)\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)\s*$/

/**
 * The image a line holds on its own: `![[pic.png]]` by its name (Obsidian looks it up in the whole
 * vault), `![alt](pic.png)` as the vault path it leads to from `notePath`. Null for anything else.
 */
export function imageOnLine(line: string, notePath: string): { target: string; alt: string; width?: number } | null {
  const embed = IMAGE_EMBED_LINE.exec(line)
  if (embed) {
    const target = embed[1].trim()
    // `![[pic.png|300]]` gives a width, not a caption.
    const width = widthOf(embed[2])
    const alt = embed[2] && width === undefined ? embed[2].trim() : target
    return isImageName(target) ? withWidth({ target, alt }, width) : null
  }
  const markdown = IMAGE_MARKDOWN_LINE.exec(line)
  if (!markdown) return null
  const address = markdown[2] || markdown[3] || ''
  if (/^[a-z][a-z0-9+.-]*:/i.test(address)) return null
  const path = safeDecode(address.split('#')[0])
  return isImageName(path) ? { target: joinNotePath(notePath, path), alt: markdown[1].trim() || path.split('/').pop() || path } : null
}

/** The vault image an address names from `notePath`; undefined for a web address or another file. */
export function vaultImage(address: string, notePath: string): string | undefined {
  if (!address || /^[a-z][a-z0-9+.-]*:/i.test(address) || address.startsWith('//')) return undefined
  const path = safeDecode(address.split('#')[0])
  return isImageName(path) ? joinNotePath(notePath, path) : undefined
}

/**
 * A line that is an HTML `<img>` of the vault alone, `<p>` or `<a>` around it aside: the image
 * it shows. Undefined for any other line.
 */
export function htmlImageOnLine(line: string, notePath: string): { target: string; alt: string; width?: number } | undefined {
  const images = line.match(HTML_IMAGE)
  if (!images || images.length !== 1 || line.replace(HTML_IMAGE, '').replace(INLINE_WRAPPER, '').trim()) return undefined
  const src = htmlAttribute(images[0], 'src') || ''
  const target = vaultImage(src, notePath)
  if (!target) return undefined
  const alt = (htmlAttribute(images[0], 'alt') || '').trim() || target.split('/').pop() || target
  return withWidth({ target, alt }, widthOf(htmlAttribute(images[0], 'width')))
}

/** `![alt](address "title")`: the address in group 2 or 3. */
const MARKDOWN_IMAGE = /!\[([^\]]*)\]\(\s*(?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\s*\)/g

/**
 * The text with each image's address changed by `change`, given the image as written: Markdown
 * images and HTML `<img>`, outside code. `change` answers the new address, or null to drop the
 * image. Web images are passed too; images of no kind it knows keep their address.
 */
export function mapImages(text: string, notePath: string, change: (image: InlineImage) => string | null): string {
  let fence: string | null = null
  return text
    .split('\n')
    .map((line) => {
      const next = fenceAfter(line, fence)
      const inCode = fence !== null || next !== null
      fence = next
      if (inCode) return line
      return mapOutsideCode(line, (prose) =>
        prose
          .replace(HTML_IMAGE, (tag) => {
            const src = htmlAttribute(tag, 'src') || ''
            const image = imageOf(src, (htmlAttribute(tag, 'alt') || '').trim(), notePath)
            if (!image) return tag
            const to = change(image)
            if (to === null) return ''
            return tag.replace(/(\ssrc\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s>]+)/i, `$1"${to}"`)
          })
          .replace(MARKDOWN_IMAGE, (whole, alt: string, angled?: string, bare?: string) => {
            const image = imageOf(angled || bare || '', alt.trim(), notePath)
            if (!image) return whole
            const to = change(image)
            return to === null ? '' : `![${alt}](${to})`
          })
      )
    })
    .join('\n')
}

function imageOf(src: string, alt: string, notePath: string): InlineImage | null {
  if (/^https?:\/\//i.test(src)) return { src, alt }
  const target = vaultImage(src, notePath)
  return target ? { src, alt, target } : null
}

/** A badge as Markdown (`![alt](url)`, maybe inside a link) or as an HTML `<img>`. */
const BADGE_TOKEN = /\[!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?[^)]*\)\]\([^)]*\)|!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?[^)]*\)|<img\b[^>]*>/gi

/**
 * The web images a line holds and nothing else, links and wrappers aside: a README's badges,
 * which the worker draws. Null for any other line, a vault image among them included.
 */
export function badgesOnLine(line: string): BadgeImage[] | null {
  const found: BadgeImage[] = []
  const rest = line.replace(BADGE_TOKEN, (whole, linkedAlt?: string, linkedUrl?: string, alt?: string, url?: string) => {
    const tag = whole.startsWith('<')
    const address = tag ? htmlAttribute(whole, 'src') || '' : linkedUrl || url || ''
    if (!/^https?:\/\//i.test(address)) return whole
    found.push({ alt: (tag ? htmlAttribute(whole, 'alt') || '' : linkedAlt ?? alt ?? '').trim(), url: address })
    return ''
  })
  return found.length && !rest.replace(INLINE_WRAPPER, '').trim() ? found : null
}

/** The images a piece of Markdown shows, each once. */
export function inlineImages(text: string, notePath: string): InlineImage[] {
  const found = new Map<string, InlineImage>()
  mapImages(text, notePath, (image) => {
    if (!found.has(image.src)) found.set(image.src, image)
    return image.src
  })
  return [...found.values()]
}
