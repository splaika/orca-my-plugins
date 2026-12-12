// Draws PowerPoint slides as positioned HTML and SVG. Text from the file only ever reaches the page
// through textContent, and images that link outside the file are never fetched.
import { attr, desc, descs, imageUrl, kid, kids, num, parseXml, path, readRels, relByType, relId, type Rel } from './xml'
import type { Zip } from './zip'

const EMU = 9525 // one CSS pixel
const SVG = 'http://www.w3.org/2000/svg'
const FALLBACK_FONTS = '"Yu Gothic UI","Meiryo","Segoe UI",sans-serif'

type Rgb = { r: number; g: number; b: number; a: number }
type Part = { path: string; doc: Document; rels: Map<string, Rel> }
type Box = { x: number; y: number; w: number; h: number; rot: number; flipH: boolean; flipV: boolean }
type Map2D = { ox: number; oy: number; sx: number; sy: number }
type Master = { part: Part; theme: Part | null; clrMap: Element | null; scheme: Map<string, Element>; major: string; minor: string }
type Ctx = {
  deck: Deck
  slide: Part
  layout: Part
  master: Master
  phColor?: Rgb
}

const css = (c: Rgb | null): string => (c ? `rgba(${c.r},${c.g},${c.b},${c.a})` : 'transparent')
const hex = (v: string): Rgb => ({
  r: parseInt(v.slice(0, 2), 16),
  g: parseInt(v.slice(2, 4), 16),
  b: parseInt(v.slice(4, 6), 16),
  a: 1
})

function toHsl({ r, g, b }: Rgb): [number, number, number] {
  const R = r / 255
  const G = g / 255
  const B = b / 255
  const max = Math.max(R, G, B)
  const min = Math.min(R, G, B)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4
  return [h / 6, s, l]
}

function fromHsl(h: number, s: number, l: number, a: number): Rgb {
  if (s === 0) {
    const v = Math.round(l * 255)
    return { r: v, g: v, b: v, a }
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const f = (t0: number): number => {
    const t = t0 < 0 ? t0 + 1 : t0 > 1 ? t0 - 1 : t0
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  return { r: Math.round(f(h + 1 / 3) * 255), g: Math.round(f(h) * 255), b: Math.round(f(h - 1 / 3) * 255), a }
}

const PRESET: Record<string, string> = {
  black: '000000',
  white: 'FFFFFF',
  red: 'FF0000',
  green: '008000',
  blue: '0000FF',
  yellow: 'FFFF00',
  gray: '808080',
  grey: '808080',
  orange: 'FFA500'
}

function color(fill: Element | null, ctx: Ctx): Rgb | null {
  if (!fill) return null
  const c =
    kid(fill, 'srgbClr') ??
    kid(fill, 'schemeClr') ??
    kid(fill, 'sysClr') ??
    kid(fill, 'prstClr') ??
    kid(fill, 'scrgbClr') ??
    kid(fill, 'hslClr')
  if (!c) return null
  return applyMods(c, baseColor(c, ctx))
}

function baseColor(c: Element, ctx: Ctx): Rgb {
  const val = attr(c, 'val') ?? ''
  switch (c.localName) {
    case 'srgbClr':
      return hex(val)
    case 'sysClr':
      return hex(attr(c, 'lastClr') ?? '000000')
    case 'prstClr':
      return hex(PRESET[val] ?? '000000')
    case 'schemeClr': {
      if (val === 'phClr') return ctx.phColor ?? hex('000000')
      const mapped = attr(ctx.master.clrMap, val) ?? ({ tx1: 'dk1', tx2: 'dk2', bg1: 'lt1', bg2: 'lt2' } as Record<string, string>)[val] ?? val
      const scheme = ctx.master.scheme.get(mapped)
      return scheme ? baseColor(scheme, ctx) : hex('000000')
    }
    default:
      return hex('000000')
  }
}

function applyMods(c: Element, start: Rgb): Rgb {
  let out = { ...start }
  for (const m of Array.from(c.children)) {
    const v = (num(m, 'val') ?? 100000) / 100000
    const [h, s, l] = toHsl(out)
    switch (m.localName) {
      case 'alpha':
        out.a = v
        break
      case 'lumMod':
        out = fromHsl(h, s, Math.min(1, l * v), out.a)
        break
      case 'lumOff':
        out = fromHsl(h, s, Math.min(1, l + v), out.a)
        break
      case 'satMod':
        out = fromHsl(h, Math.min(1, s * v), l, out.a)
        break
      case 'tint':
        out = fromHsl(h, s, l + (1 - l) * (1 - v), out.a)
        break
      case 'shade':
        out = fromHsl(h, s, l * v, out.a)
        break
    }
  }
  return out
}

const presetPath = (geom: string, w: number, h: number, adj: Record<string, number>): string | null => {
  const m = Math.min(w, h)
  const a = (name: string, dflt: number): number => (adj[name] ?? dflt) / 100000
  switch (geom) {
    case 'ellipse':
    case 'flowChartConnector':
      return `M0 ${h / 2}A${w / 2} ${h / 2} 0 1 1 ${w} ${h / 2}A${w / 2} ${h / 2} 0 1 1 0 ${h / 2}Z`
    case 'roundRect':
    case 'flowChartTerminator':
    case 'flowChartAlternateProcess': {
      const r = geom === 'roundRect' ? m * a('adj', 16667) : m / 2
      return `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`
    }
    case 'round2SameRect': {
      const r = m * a('adj1', 16667)
      return `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h}H0V${r}A${r} ${r} 0 0 1 ${r} 0Z`
    }
    case 'triangle':
    case 'flowChartExtract':
      return `M${w * a('adj', 50000)} 0L${w} ${h}H0Z`
    case 'rtTriangle':
      return `M0 0L${w} ${h}H0Z`
    case 'diamond':
    case 'flowChartDecision':
      return `M${w / 2} 0L${w} ${h / 2}L${w / 2} ${h}L0 ${h / 2}Z`
    case 'parallelogram':
    case 'flowChartInputOutput': {
      const d = m * a('adj', 25000)
      return `M${d} 0H${w}L${w - d} ${h}H0Z`
    }
    case 'trapezoid': {
      const d = m * a('adj', 25000)
      return `M${d} 0H${w - d}L${w} ${h}H0Z`
    }
    case 'pentagon':
      return `M${w / 2} 0L${w} ${h * 0.382}L${w * 0.809} ${h}H${w * 0.191}L0 ${h * 0.382}Z`
    case 'hexagon': {
      const d = m * a('adj', 25000)
      return `M${d} 0H${w - d}L${w} ${h / 2}L${w - d} ${h}H${d}L0 ${h / 2}Z`
    }
    case 'octagon': {
      const d = m * a('adj', 29289)
      return `M${d} 0H${w - d}L${w} ${d}V${h - d}L${w - d} ${h}H${d}L0 ${h - d}V${d}Z`
    }
    case 'homePlate': {
      const d = m * a('adj', 50000)
      return `M0 0H${w - d}L${w} ${h / 2}L${w - d} ${h}H0Z`
    }
    case 'chevron': {
      const d = m * a('adj', 50000)
      return `M0 0H${w - d}L${w} ${h / 2}L${w - d} ${h}H0L${d} ${h / 2}Z`
    }
    case 'plus':
    case 'flowChartSummingJunction': {
      const d = m * a('adj', 25000)
      return `M${d} 0H${w - d}V${d}H${w}V${h - d}H${w - d}V${h}H${d}V${h - d}H0V${d}H${d}Z`
    }
    case 'rightArrow': {
      const t = (h * a('adj1', 50000)) / 2
      const hd = m * a('adj2', 50000)
      return `M0 ${h / 2 - t}H${w - hd}V0L${w} ${h / 2}L${w - hd} ${h}V${h / 2 + t}H0Z`
    }
    case 'leftArrow': {
      const t = (h * a('adj1', 50000)) / 2
      const hd = m * a('adj2', 50000)
      return `M${w} ${h / 2 - t}H${hd}V0L0 ${h / 2}L${hd} ${h}V${h / 2 + t}H${w}Z`
    }
    case 'downArrow': {
      const t = (w * a('adj1', 50000)) / 2
      const hd = m * a('adj2', 50000)
      return `M${w / 2 - t} 0H${w / 2 + t}V${h - hd}H${w}L${w / 2} ${h}L0 ${h - hd}H${w / 2 - t}Z`
    }
    case 'upArrow': {
      const t = (w * a('adj1', 50000)) / 2
      const hd = m * a('adj2', 50000)
      return `M${w / 2 - t} ${h}H${w / 2 + t}V${hd}H${w}L${w / 2} 0L0 ${hd}H${w / 2 - t}Z`
    }
    default:
      return null
  }
}

function customPath(geom: Element, w: number, h: number): string | null {
  const paths = kids(kid(geom, 'pathLst'), 'path')
  if (!paths.length) return null
  let d = ''
  for (const p of paths) {
    const sx = (num(p, 'w') ?? 0) > 0 ? w / num(p, 'w')! : 1 / EMU
    const sy = (num(p, 'h') ?? 0) > 0 ? h / num(p, 'h')! : 1 / EMU
    const pt = (e: Element): string => `${(num(e, 'x') ?? 0) * sx} ${(num(e, 'y') ?? 0) * sy}`
    for (const c of Array.from(p.children)) {
      const pts = kids(c, 'pt')
      if (c.localName === 'moveTo') d += `M${pt(pts[0])}`
      else if (c.localName === 'lnTo') d += `L${pt(pts[0])}`
      else if (c.localName === 'cubicBezTo') d += `C${pts.map(pt).join(' ')}`
      else if (c.localName === 'quadBezTo') d += `Q${pts.map(pt).join(' ')}`
      else if (c.localName === 'close') d += 'Z'
    }
  }
  return d
}

export class Deck {
  images = new Map<string, string>()
  private masters = new Map<string, Master>()
  private parts = new Map<string, Promise<Part>>()
  slidePaths: string[] = []
  width = 1280
  height = 720
  defaultText: Element | null = null

  constructor(public zip: Zip) {}

  part(p: string): Promise<Part> {
    let hit = this.parts.get(p)
    if (!hit) {
      hit = (async () => ({ path: p, doc: parseXml(await this.zip.text(p)), rels: await readRels(this.zip, p) }))()
      this.parts.set(p, hit)
    }
    return hit
  }

  async open(): Promise<void> {
    const pres = await this.part('ppt/presentation.xml')
    const root = pres.doc.documentElement
    const size = kid(root, 'sldSz')
    this.width = (num(size, 'cx') ?? 12192000) / EMU
    this.height = (num(size, 'cy') ?? 6858000) / EMU
    this.defaultText = kid(root, 'defaultTextStyle')
    for (const s of kids(kid(root, 'sldIdLst'), 'sldId')) {
      const rel = pres.rels.get(relId(s) ?? '')
      if (rel && this.zip.has(rel.target)) this.slidePaths.push(rel.target)
    }
  }

  async master(p: string): Promise<Master> {
    const hit = this.masters.get(p)
    if (hit) return hit
    const part = await this.part(p)
    const themeRel = relByType(part.rels, 'theme')
    const theme = themeRel ? await this.part(themeRel.target) : null
    const scheme = new Map<string, Element>()
    const clr = desc(theme?.doc, 'clrScheme')
    for (const c of Array.from(clr?.children ?? [])) if (c.children[0]) scheme.set(c.localName, c.children[0])
    const fonts = desc(theme?.doc, 'fontScheme')
    const face = (k: string): string => {
      const f = kid(fonts, k)
      return [attr(kid(f, 'latin'), 'typeface'), attr(kid(f, 'ea'), 'typeface')].filter(Boolean).join('","')
    }
    const m: Master = { part, theme, clrMap: kid(part.doc.documentElement, 'clrMap'), scheme, major: face('majorFont'), minor: face('minorFont') }
    this.masters.set(p, m)
    return m
  }

  /** Builds one slide at its native size; the caller scales it to fit. */
  async render(index: number, attach: (el: HTMLElement) => void): Promise<{ el: HTMLElement; notes: string; hidden: boolean }> {
    const slide = await this.part(this.slidePaths[index])
    const layoutRel = relByType(slide.rels, 'slideLayout')
    const layout = await this.part(layoutRel!.target)
    const masterRel = relByType(layout.rels, 'slideMaster')
    const master = await this.master(masterRel!.target)
    const ctx: Ctx = { deck: this, slide, layout, master }

    const el = document.createElement('div')
    el.style.cssText = `position:relative;overflow:hidden;width:${this.width}px;height:${this.height}px;background:#fff;color:#000;font-family:${FALLBACK_FONTS}`
    await this.background(el, ctx)
    attach(el)

    const root = slide.doc.documentElement
    const showMaster = (p: Part): boolean => attr(p.doc.documentElement, 'showMasterSp') !== '0'
    const ident: Map2D = { ox: 0, oy: 0, sx: 1, sy: 1 }
    if (showMaster(slide) && showMaster(layout)) await this.tree(master.part, el, { ...ctx, slide: master.part }, ident, true)
    if (showMaster(slide)) await this.tree(layout, el, { ...ctx, slide: layout }, ident, true)
    await this.tree(slide, el, ctx, ident, false)

    return { el, notes: await this.notes(slide), hidden: attr(root, 'show') === '0' }
  }

  private async notes(slide: Part): Promise<string> {
    const rel = relByType(slide.rels, 'notesSlide')
    if (!rel || !this.zip.has(rel.target)) return ''
    const part = await this.part(rel.target)
    for (const sp of descs(part.doc, 'sp')) {
      if (attr(desc(sp, 'ph'), 'type') !== 'body') continue
      return kids(kid(sp, 'txBody'), 'p')
        .map((p) => descs(p, 't').map((t) => t.textContent).join(''))
        .join('\n')
        .trim()
    }
    return ''
  }

  private async background(el: HTMLElement, ctx: Ctx): Promise<void> {
    for (const part of [ctx.slide, ctx.layout, ctx.master.part]) {
      const bg = path(part.doc.documentElement, 'cSld', 'bg')
      if (!bg) continue
      const pr = kid(bg, 'bgPr')
      if (pr) {
        await this.applyFill(el, pr, { ...ctx, slide: part })
        return
      }
      const ref = kid(bg, 'bgRef')
      if (ref) {
        const idx = num(ref, 'idx') ?? 0
        const phColor = color(ref, ctx) ?? undefined
        const list = desc(ctx.master.theme?.doc, 'bgFillStyleLst')
        const style = list?.children[idx - 1001]
        if (style) {
          const holder = style.ownerDocument.createElementNS(style.namespaceURI, 'x')
          holder.append(style.cloneNode(true))
          await this.applyFill(el, holder, { ...ctx, phColor })
        } else if (phColor) el.style.background = css(phColor)
        return
      }
    }
  }

  /** CSS fill from whichever fill child `owner` has. Returns false when it has none. */
  private async applyFill(el: HTMLElement, owner: Element, ctx: Ctx): Promise<boolean> {
    if (kid(owner, 'noFill')) {
      el.style.background = 'transparent'
      return true
    }
    const solid = kid(owner, 'solidFill')
    if (solid) {
      el.style.background = css(color(solid, ctx))
      return true
    }
    const grad = kid(owner, 'gradFill')
    if (grad) {
      el.style.background = gradientCss(grad, ctx)
      return true
    }
    const blip = kid(owner, 'blipFill')
    if (blip) {
      const url = await this.blip(blip, ctx)
      if (url) {
        el.style.backgroundImage = `url("${url}")`
        el.style.backgroundSize = '100% 100%'
      }
      return true
    }
    return false
  }

  private async blip(owner: Element, ctx: Ctx): Promise<string | null> {
    const id = attr(kid(owner, 'blip'), 'embed')
    const rel = id ? ctx.slide.rels.get(id) : undefined
    // Linked (external) pictures are skipped so opening a file never reaches the network.
    if (!rel || rel.external) return null
    return imageUrl(this.zip, rel.target, this.images)
  }

  private async tree(part: Part, host: HTMLElement, ctx: Ctx, map: Map2D, skipPlaceholders: boolean): Promise<void> {
    const tree = path(part.doc.documentElement, 'cSld', 'spTree')
    if (tree) await this.children(tree, host, ctx, map, skipPlaceholders)
  }

  private async children(tree: Element, host: HTMLElement, ctx: Ctx, map: Map2D, skipPh: boolean): Promise<void> {
    for (const raw of Array.from(tree.children)) {
      let c: Element | null = raw
      if (c.localName === 'AlternateContent') c = kid(c, 'Fallback')?.children[0] ?? kid(c, 'Choice')?.children[0] ?? null
      if (!c) continue
      try {
        await this.node(c, host, ctx, map, skipPh)
      } catch (e) {
        console.warn('shape skipped', e)
      }
    }
  }

  private async node(c: Element, host: HTMLElement, ctx: Ctx, map: Map2D, skipPh: boolean): Promise<void> {
    switch (c.localName) {
      case 'sp':
      case 'cxnSp':
        if (skipPh && desc(kid(c, 'nvSpPr'), 'ph')) return
        await this.shape(c, host, ctx, map)
        return
      case 'pic':
        await this.picture(c, host, ctx, map)
        return
      case 'grpSp':
        await this.group(c, host, ctx, map, skipPh)
        return
      case 'graphicFrame':
        await this.frame(c, host, ctx, map)
        return
    }
  }

  private async group(c: Element, host: HTMLElement, ctx: Ctx, map: Map2D, skipPh: boolean): Promise<void> {
    const x = kid(kid(c, 'grpSpPr'), 'xfrm')
    const next = { ...map }
    if (x) {
      const off = kid(x, 'off')
      const ext = kid(x, 'ext')
      const chOff = kid(x, 'chOff')
      const chExt = kid(x, 'chExt')
      const rx = (num(chExt, 'cx') ?? 0) > 0 ? (num(ext, 'cx') ?? 0) / num(chExt, 'cx')! : 1
      const ry = (num(chExt, 'cy') ?? 0) > 0 ? (num(ext, 'cy') ?? 0) / num(chExt, 'cy')! : 1
      next.sx = map.sx * rx
      next.sy = map.sy * ry
      next.ox = map.ox + map.sx * (num(off, 'x') ?? 0) - next.sx * (num(chOff, 'x') ?? 0)
      next.oy = map.oy + map.sy * (num(off, 'y') ?? 0) - next.sy * (num(chOff, 'y') ?? 0)
    }
    await this.children(c, host, ctx, next, skipPh)
  }

  private box(x: Element | null, map: Map2D): Box | null {
    if (!x) return null
    const off = kid(x, 'off')
    const ext = kid(x, 'ext')
    return {
      x: (map.ox + map.sx * (num(off, 'x') ?? 0)) / EMU,
      y: (map.oy + map.sy * (num(off, 'y') ?? 0)) / EMU,
      w: (map.sx * (num(ext, 'cx') ?? 0)) / EMU,
      h: (map.sy * (num(ext, 'cy') ?? 0)) / EMU,
      rot: (num(x, 'rot') ?? 0) / 60000,
      flipH: attr(x, 'flipH') === '1',
      flipV: attr(x, 'flipV') === '1'
    }
  }

  private place(b: Box): HTMLElement {
    const el = document.createElement('div')
    el.style.cssText = `position:absolute;box-sizing:border-box;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`
    if (b.rot) el.style.transform = `rotate(${b.rot}deg)`
    return el
  }

  private placeholderSources(sp: Element, ctx: Ctx): Element[] {
    const ph = desc(kid(sp, 'nvSpPr'), 'ph')
    if (!ph) return []
    const type = attr(ph, 'type')
    const idx = attr(ph, 'idx')
    const out: Element[] = []
    const fromTree = (part: Part, byIdx: boolean): Element | null => {
      const shapes = kids(path(part.doc.documentElement, 'cSld', 'spTree'), 'sp')
      const hasPh = shapes.map((s) => ({ s, p: desc(kid(s, 'nvSpPr'), 'ph') })).filter((x) => x.p)
      if (byIdx && idx !== null) {
        const hit = hasPh.find((x) => attr(x.p, 'idx') === idx)
        if (hit) return hit.s
      }
      const same = (t: string | null): boolean =>
        t === type || (type === 'ctrTitle' && t === 'title') || (type === 'subTitle' && t === 'body') || (!type && t === 'body')
      return hasPh.find((x) => same(attr(x.p, 'type')))?.s ?? null
    }
    if (ctx.slide !== ctx.layout) {
      const l = fromTree(ctx.layout, true)
      if (l) out.push(l)
    }
    const m = fromTree(ctx.master.part, false)
    if (m) out.push(m)
    return out
  }

  private async shape(sp: Element, host: HTMLElement, ctx: Ctx, map: Map2D): Promise<void> {
    const pr = kid(sp, 'spPr')
    const inherited = this.placeholderSources(sp, ctx)
    const xfrm = kid(pr, 'xfrm') ?? inherited.map((s) => kid(kid(s, 'spPr'), 'xfrm')).find(Boolean) ?? null
    const b = this.box(xfrm, map)
    if (!b) return
    const el = this.place(b)
    const style = kid(sp, 'style')
    const geomOwner = [pr, ...inherited.map((s) => kid(s, 'spPr'))].find((p) => kid(p, 'prstGeom') || kid(p, 'custGeom')) ?? pr
    const prst = kid(geomOwner, 'prstGeom')
    const cust = kid(geomOwner, 'custGeom')
    const geom = attr(prst, 'prst') ?? 'rect'
    const adj: Record<string, number> = {}
    for (const g of kids(kid(prst, 'avLst'), 'gd')) {
      const m = /val\s+(-?\d+)/.exec(attr(g, 'fmla') ?? '')
      if (m) adj[attr(g, 'name') ?? ''] = Number(m[1])
    }
    const isLine = geom === 'line' || geom.startsWith('straightConnector') || geom.startsWith('bentConnector') || geom.startsWith('curvedConnector')
    const d = cust ? customPath(cust, b.w, b.h) : isLine ? `M0 0L${b.w} ${b.h}` : presetPath(geom, b.w, b.h, adj)
    const fill = await this.fillOf([pr, ...inherited.map((s) => kid(s, 'spPr'))], style, ctx)
    const ln = this.lineOf([pr, ...inherited.map((s) => kid(s, 'spPr'))], style, ctx)

    if (d) {
      const svg = document.createElementNS(SVG, 'svg')
      svg.setAttribute('width', String(Math.max(b.w, 1)))
      svg.setAttribute('height', String(Math.max(b.h, 1)))
      svg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible'
      const transform: string[] = []
      if (b.flipH) transform.push('scaleX(-1)')
      if (b.flipV) transform.push('scaleY(-1)')
      if (transform.length) svg.style.transform = transform.join(' ')
      const p = document.createElementNS(SVG, 'path')
      p.setAttribute('d', d)
      p.setAttribute('fill', isLine ? 'none' : fill.css || 'none')
      p.setAttribute('stroke', ln ? css(ln.color) : 'none')
      if (ln) {
        p.setAttribute('stroke-width', String(ln.width))
        if (ln.dash) p.setAttribute('stroke-dasharray', ln.dash)
        if (isLine) this.arrowHead(svg, b, ln, kid(kid(pr, 'ln'), 'tailEnd'), kid(kid(pr, 'ln'), 'headEnd'))
      }
      svg.prepend(p)
      el.append(svg)
    } else {
      if (fill.css) el.style.background = fill.css
      if (ln) el.style.border = `${ln.width}px ${ln.dash ? 'dashed' : 'solid'} ${css(ln.color)}`
    }
    if (fill.image) {
      el.style.backgroundImage = `url("${fill.image}")`
      el.style.backgroundSize = '100% 100%'
    }
    const tx = kid(sp, 'txBody') ?? kid(sp, 'txXfrm')
    if (kid(sp, 'txBody')) this.text(kid(sp, 'txBody')!, el, ctx, sp, inherited)
    void tx
    host.append(el)
  }

  private arrowHead(svg: SVGElement, b: Box, ln: { color: Rgb; width: number }, tail: Element | null, head: Element | null): void {
    const add = (x: number, y: number, fromX: number, fromY: number): void => {
      const size = Math.max(ln.width * 3.5, 7)
      const ang = Math.atan2(y - fromY, x - fromX)
      const p = document.createElementNS(SVG, 'path')
      const a1 = ang + Math.PI * 0.86
      const a2 = ang - Math.PI * 0.86
      p.setAttribute('d', `M${x} ${y}L${x + size * Math.cos(a1)} ${y + size * Math.sin(a1)}L${x + size * Math.cos(a2)} ${y + size * Math.sin(a2)}Z`)
      p.setAttribute('fill', css(ln.color))
      svg.append(p)
    }
    if (tail && attr(tail, 'type') !== 'none') add(b.w, b.h, 0, 0)
    if (head && attr(head, 'type') !== 'none') add(0, 0, b.w, b.h)
  }

  private async fillOf(owners: (Element | null)[], style: Element | null, ctx: Ctx): Promise<{ css: string; image: string | null }> {
    for (const o of owners) {
      if (!o) continue
      if (kid(o, 'noFill')) return { css: '', image: null }
      const solid = kid(o, 'solidFill')
      if (solid) return { css: css(color(solid, ctx)), image: null }
      const grad = kid(o, 'gradFill')
      if (grad) return { css: gradientSolid(grad, ctx), image: null }
      if (kid(o, 'blipFill')) return { css: '', image: await this.blip(kid(o, 'blipFill')!, ctx) }
    }
    const ref = kid(style, 'fillRef')
    const idx = num(ref, 'idx') ?? 0
    if (ref && idx > 0) {
      const base = color(ref, ctx)
      const item = desc(ctx.master.theme?.doc, 'fillStyleLst')?.children[idx - 1]
      const inner = { ...ctx, phColor: base ?? undefined }
      if (item?.localName === 'solidFill') return { css: css(color(item, inner)), image: null }
      if (item?.localName === 'gradFill') return { css: gradientSolid(item, inner), image: null }
      return { css: css(base), image: null }
    }
    return { css: '', image: null }
  }

  private lineOf(owners: (Element | null)[], style: Element | null, ctx: Ctx): { color: Rgb; width: number; dash: string | null } | null {
    const lns = owners.map((o) => kid(o, 'ln')).filter(Boolean) as Element[]
    if (lns[0] && kid(lns[0], 'noFill')) return null
    const ref = kid(style, 'lnRef')
    const idx = num(ref, 'idx') ?? 0
    const themeLn = idx > 0 ? desc(ctx.master.theme?.doc, 'lnStyleLst')?.children[idx - 1] : null
    const base = ref ? (color(ref, ctx) ?? undefined) : undefined
    const solid = lns.map((l) => kid(l, 'solidFill')).find(Boolean)
    const c = solid ? color(solid, ctx) : idx > 0 ? (color(kid(themeLn, 'solidFill'), { ...ctx, phColor: base }) ?? base ?? null) : null
    if (!c) return null
    const w = lns.map((l) => num(l, 'w')).find((v) => v !== null) ?? num(themeLn, 'w') ?? 9525
    const dash = attr(kid(lns[0], 'prstDash'), 'val')
    const px = Math.max(w / EMU, 0.5)
    return { color: c, width: px, dash: dash && dash !== 'solid' ? `${px * 3} ${px * 2}` : null }
  }

  private async picture(c: Element, host: HTMLElement, ctx: Ctx, map: Map2D): Promise<void> {
    const pr = kid(c, 'spPr')
    const b = this.box(kid(pr, 'xfrm'), map)
    if (!b) return
    const el = this.place(b)
    const blipFill = kid(c, 'blipFill')
    const url = blipFill ? await this.blip(blipFill, ctx) : null
    if (!url) {
      el.style.cssText += ';background:repeating-linear-gradient(45deg,#eee,#eee 8px,#f7f7f7 8px,#f7f7f7 16px);display:flex;align-items:center;justify-content:center;color:#777;font:12px sans-serif'
      el.textContent = '表示できない画像'
      host.append(el)
      return
    }
    el.style.overflow = 'hidden'
    if (attr(kid(pr, 'prstGeom'), 'prst') === 'ellipse') el.style.borderRadius = '50%'
    if (attr(kid(pr, 'prstGeom'), 'prst') === 'roundRect') el.style.borderRadius = `${Math.min(b.w, b.h) * 0.08}px`
    const img = document.createElement('img')
    const crop = kid(blipFill, 'srcRect')
    const l = (num(crop, 'l') ?? 0) / 100000
    const t = (num(crop, 't') ?? 0) / 100000
    const r = (num(crop, 'r') ?? 0) / 100000
    const bt = (num(crop, 'b') ?? 0) / 100000
    const fw = 1 / Math.max(1 - l - r, 0.01)
    const fh = 1 / Math.max(1 - t - bt, 0.01)
    img.style.cssText = `position:absolute;left:${-l * fw * 100}%;top:${-t * fh * 100}%;width:${fw * 100}%;height:${fh * 100}%;max-width:none`
    if (b.flipH || b.flipV) img.style.transform = `scale(${b.flipH ? -1 : 1},${b.flipV ? -1 : 1})`
    img.src = url
    el.append(img)
    host.append(el)
  }

  private async frame(c: Element, host: HTMLElement, ctx: Ctx, map: Map2D): Promise<void> {
    const b = this.box(kid(c, 'xfrm'), map)
    if (!b) return
    const data = desc(c, 'graphicData')
    const tbl = kid(data, 'tbl')
    if (tbl) {
      host.append(this.table(tbl, b, ctx))
      return
    }
    const chart = kid(data, 'chart')
    if (chart) {
      const rel = ctx.slide.rels.get(relId(chart) ?? '')
      if (rel) host.append(await this.chart(rel.target, b, ctx))
      return
    }
    const dgm = kid(data, 'relIds')
    if (dgm) {
      // SmartArt: PowerPoint stores a flattened drawing beside the data model.
      const rel = relByType(ctx.slide.rels, 'diagramDrawing') ?? [...ctx.slide.rels.values()].find((r) => r.type.endsWith('diagramDrawing'))
      if (rel && this.zip.has(rel.target)) {
        const part = await this.part(rel.target)
        const tree = desc(part.doc, 'spTree')
        const holder = this.place(b)
        if (tree) await this.children(tree, holder, { ...ctx, slide: part }, { ox: 0, oy: 0, sx: 1, sy: 1 }, false)
        host.append(holder)
      }
    }
  }

  private table(tbl: Element, b: Box, ctx: Ctx): HTMLElement {
    const el = this.place(b)
    const t = document.createElement('table')
    t.style.cssText = 'border-collapse:collapse;table-layout:fixed;width:100%'
    const pr = kid(tbl, 'tblPr')
    const firstRow = attr(pr, 'firstRow') === '1'
    const cg = document.createElement('colgroup')
    for (const g of kids(kid(tbl, 'tblGrid'), 'gridCol')) {
      const col = document.createElement('col')
      col.style.width = `${(num(g, 'w') ?? 0) / EMU}px`
      cg.append(col)
    }
    t.append(cg)
    kids(tbl, 'tr').forEach((tr, rowIndex) => {
      const row = document.createElement('tr')
      row.style.height = `${(num(tr, 'h') ?? 0) / EMU}px`
      for (const tc of kids(tr, 'tc')) {
        if (attr(tc, 'hMerge') === '1' || attr(tc, 'vMerge') === '1') continue
        const td = document.createElement('td')
        const span = num(tc, 'gridSpan')
        const rows = num(tc, 'rowSpan')
        if (span) td.colSpan = span
        if (rows) td.rowSpan = rows
        const tcPr = kid(tc, 'tcPr')
        const ml = (num(tcPr, 'marL') ?? 91440) / EMU
        const mr = (num(tcPr, 'marR') ?? 91440) / EMU
        const mt = (num(tcPr, 'marT') ?? 45720) / EMU
        const mb = (num(tcPr, 'marB') ?? 45720) / EMU
        td.style.cssText = `padding:${mt}px ${mr}px ${mb}px ${ml}px;vertical-align:${{ ctr: 'middle', b: 'bottom' }[attr(tcPr, 'anchor') ?? ''] ?? 'top'};border:1px solid rgba(128,128,128,.45);word-break:break-word`
        const solid = kid(tcPr, 'solidFill')
        if (solid) td.style.background = css(color(solid, ctx))
        for (const [k, side] of [['lnL', 'Left'], ['lnR', 'Right'], ['lnT', 'Top'], ['lnB', 'Bottom']] as const) {
          const l = kid(tcPr, k)
          if (!l) continue
          const value = kid(l, 'noFill') ? 'none' : `${Math.max((num(l, 'w') ?? 9525) / EMU, 0.5)}px solid ${css(color(kid(l, 'solidFill'), ctx))}`
          ;(td.style as any)[`border${side}`] = value
        }
        const body = kid(tc, 'txBody')
        if (body) {
          const box = document.createElement('div')
          this.paragraphs(body, box, ctx, null, [], 1, firstRow && rowIndex === 0)
          td.append(box)
        }
        row.append(td)
      }
      t.append(row)
    })
    el.append(t)
    return el
  }

  private async chart(part: string, b: Box, ctx: Ctx): Promise<HTMLElement> {
    const el = this.place(b)
    el.style.cssText += ';background:rgba(127,127,127,.06);display:flex;flex-direction:column;font:12px sans-serif;color:inherit;overflow:hidden;padding:8px'
    if (!this.zip.has(part)) return el
    const doc = (await this.part(part)).doc
    const title = descs(desc(doc, 'title'), 't').map((t) => t.textContent).join('')
    const series = descs(doc, 'ser').map((s) => ({
      name: desc(kid(s, 'tx'), 'v')?.textContent ?? '',
      cats: descs(kid(s, 'cat'), 'pt').map((p) => kid(p, 'v')?.textContent ?? ''),
      vals: descs(kid(s, 'val'), 'pt').map((p) => Number(kid(p, 'v')?.textContent ?? 0))
    }))
    const caption = document.createElement('div')
    caption.style.cssText = 'font-weight:600;margin-bottom:6px;font-size:14px'
    caption.textContent = title || 'グラフ'
    el.append(caption)
    const palette = ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].map((k) => {
      const c = ctx.master.scheme.get(k)
      return c ? css(baseColor(c, ctx)) : '#4472c4'
    })
    const max = Math.max(1e-9, ...series.flatMap((s) => s.vals.map(Math.abs)))
    const list = document.createElement('div')
    list.style.cssText = 'flex:1;display:flex;flex-direction:column;gap:3px;justify-content:center;min-height:0'
    const cats = series[0]?.cats ?? []
    const rows = cats.length ? cats : (series[0]?.vals ?? []).map((_, i) => String(i + 1))
    rows.slice(0, 24).forEach((cat, i) => {
      for (const [si, s] of series.entries()) {
        const row = document.createElement('div')
        row.style.cssText = 'display:flex;align-items:center;gap:6px;min-height:0'
        const label = document.createElement('span')
        label.style.cssText = 'width:30%;text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'
        label.textContent = si === 0 ? cat : ''
        const bar = document.createElement('span')
        bar.style.cssText = `height:10px;width:${(Math.abs(s.vals[i] ?? 0) / max) * 55}%;background:${palette[si % 6]}`
        const value = document.createElement('span')
        value.textContent = s.vals[i] === undefined ? '' : String(s.vals[i])
        row.append(label, bar, value)
        list.append(row)
      }
    })
    el.append(list)
    return el
  }

  private text(body: Element, el: HTMLElement, ctx: Ctx, sp: Element, inherited: Element[]): void {
    const bodies = [body, ...inherited.map((s) => kid(s, 'txBody'))].filter(Boolean) as Element[]
    const prs = bodies.map((b) => kid(b, 'bodyPr'))
    const first = <T,>(f: (e: Element | null) => T | null): T | null => {
      for (const p of prs) {
        const v = f(p)
        if (v !== null && v !== undefined) return v
      }
      return null
    }
    const box = document.createElement('div')
    const l = (first((p) => num(p, 'lIns')) ?? 91440) / EMU
    const r = (first((p) => num(p, 'rIns')) ?? 91440) / EMU
    const t = (first((p) => num(p, 'tIns')) ?? 45720) / EMU
    const b = (first((p) => num(p, 'bIns')) ?? 45720) / EMU
    const anchor = first((p) => attr(p, 'anchor')) ?? 't'
    const wrap = first((p) => attr(p, 'wrap')) ?? 'square'
    const vert = first((p) => attr(p, 'vert'))
    const justify = { t: 'flex-start', ctr: 'center', b: 'flex-end' }[anchor] ?? 'flex-start'
    box.style.cssText = `position:absolute;inset:0;box-sizing:border-box;display:flex;flex-direction:column;justify-content:${justify};padding:${t}px ${r}px ${b}px ${l}px;overflow:visible;${wrap === 'none' ? 'white-space:nowrap;' : ''}`
    if (vert === 'vert' || vert === 'eaVert') box.style.writingMode = 'vertical-rl'
    const auto = kid(prs[0], 'normAutofit')
    const scale = (num(auto, 'fontScale') ?? 100000) / 100000
    this.paragraphs(body, box, ctx, sp, inherited, scale, false)
    if (box.textContent || box.childElementCount) el.append(box)
  }

  private paragraphs(body: Element, box: HTMLElement, ctx: Ctx, sp: Element | null, inherited: Element[], scale: number, bold: boolean): void {
    const ph = sp ? desc(kid(sp, 'nvSpPr'), 'ph') : null
    const type = attr(ph, 'type')
    const styles = kid(ctx.master.part.doc.documentElement, 'txStyles')
    const family = type === 'title' || type === 'ctrTitle' ? kid(styles, 'titleStyle') : ph && !['dt', 'ftr', 'sldNum'].includes(type ?? '') ? kid(styles, 'bodyStyle') : kid(styles, 'otherStyle')
    const chain: (Element | null)[] = [this.defaultText, family, ...[...inherited].reverse().map((s) => kid(kid(s, 'txBody'), 'lstStyle')), kid(body, 'lstStyle')]
    const counters = new Map<number, number>()
    for (const p of kids(body, 'p')) {
      const pPr = kid(p, 'pPr')
      const lvl = num(pPr, 'lvl') ?? 0
      const name = `lvl${lvl + 1}pPr`
      const levels = [...chain.map((c) => kid(c, name)), pPr]
      const pick = (f: (e: Element) => string | number | null): any => {
        let out: any = null
        for (const e of levels) {
          if (!e) continue
          const v = f(e)
          if (v !== null) out = v
        }
        return out
      }
      const child = (n: string): Element | null => {
        let out: Element | null = null
        for (const e of levels) {
          const k = kid(e, n)
          if (k) out = k
        }
        return out
      }
      const rBase: Element[] = levels.map((e) => kid(e, 'defRPr')).filter(Boolean) as Element[]
      const div = document.createElement('div')
      const algn = pick((e) => attr(e, 'algn'))
      div.style.textAlign = ({ ctr: 'center', r: 'right', just: 'justify', dist: 'justify' } as Record<string, string>)[algn] ?? 'left'
      const marL = (pick((e) => num(e, 'marL')) ?? 0) / EMU
      const indent = (pick((e) => num(e, 'indent')) ?? 0) / EMU
      div.style.marginLeft = `${marL}px`
      div.style.textIndent = `${indent}px`
      const sizes = kids(p, 'r').map((r) => this.runSize(kid(r, 'rPr'), rBase) * scale)
      const size = Math.max(...sizes, this.runSize(kid(p, 'endParaRPr'), rBase) * (sizes.length ? 0 : scale), 0) || 18 * scale
      const spacing = (el: Element | null, side: 'marginTop' | 'marginBottom'): void => {
        if (!el) return
        const pts = num(kid(el, 'spcPts'), 'val')
        const pct = num(kid(el, 'spcPct'), 'val')
        if (pts !== null) div.style[side] = `${(pts / 100) * (96 / 72)}px`
        else if (pct !== null) div.style[side] = `${(pct / 100000) * size * (96 / 72) * 1.2}px`
      }
      spacing(child('spcBef'), 'marginTop')
      spacing(child('spcAft'), 'marginBottom')
      const ln = child('lnSpc')
      const pct = num(kid(ln, 'spcPct'), 'val')
      const pts = num(kid(ln, 'spcPts'), 'val')
      div.style.lineHeight = pts !== null ? `${(pts / 100) * (96 / 72)}px` : String(((pct ?? 100000) / 100000) * 1.2)

      const runs = Array.from(p.children).filter((c) => ['r', 'br', 'fld'].includes(c.localName))
      const hasText = runs.length > 0
      const bullet = hasText ? this.bullet(child, counters, lvl) : null
      if (!(child('buAutoNum') && hasText)) counters.delete(lvl)
      if (bullet) {
        const s = document.createElement('span')
        s.style.cssText = `display:inline-block;text-indent:0;min-width:${Math.abs(indent)}px;font-size:${size * (96 / 72)}px`
        const clr = child('buClr')
        const first = runs.find((r) => r.localName === 'r')
        s.style.color = css(clr ? color(clr, ctx) : this.runColor(kid(first, 'rPr'), rBase, sp, ctx))
        s.textContent = bullet
        div.append(s)
      }
      for (const r of runs) {
        if (r.localName === 'br') {
          div.append(document.createElement('br'))
          continue
        }
        const span = document.createElement('span')
        span.textContent = kid(r, 't')?.textContent ?? ''
        this.styleRun(span, kid(r, 'rPr'), rBase, sp, ctx, scale, bold)
        div.append(span)
      }
      if (!hasText) {
        const blank = document.createElement('span')
        blank.textContent = '​'
        blank.style.fontSize = `${size * (96 / 72)}px`
        div.append(blank)
      }
      box.append(div)
    }
  }

  private bullet(child: (n: string) => Element | null, counters: Map<number, number>, lvl: number): string | null {
    if (child('buNone')) return null
    const auto = child('buAutoNum')
    if (auto) {
      const start = num(auto, 'startAt') ?? 1
      const n = counters.get(lvl) ?? start
      counters.set(lvl, n + 1)
      const type = attr(auto, 'type') ?? 'arabicPeriod'
      const alpha = String.fromCharCode(96 + ((n - 1) % 26) + 1)
      const base = type.startsWith('alphaUc') ? alpha.toUpperCase() : type.startsWith('alphaLc') ? alpha : String(n)
      return type.endsWith('ParenBoth') ? `(${base})` : type.endsWith('ParenR') ? `${base})` : `${base}.`
    }
    const ch = attr(child('buChar'), 'char')
    if (ch === null) return null
    return ({ '§': '▪', Ø: '➢', ü: '✓', q: '❑', v: '❖', n: '■', l: '●', o: '○' } as Record<string, string>)[ch] ?? ch
  }

  private runSize(rPr: Element | null, base: Element[]): number {
    let sz = num(rPr, 'sz')
    for (let i = base.length - 1; sz === null && i >= 0; i--) sz = num(base[i], 'sz')
    return (sz ?? 1800) / 100
  }

  private runColor(rPr: Element | null, base: Element[], sp: Element | null, ctx: Ctx): Rgb | null {
    for (const e of [rPr, ...[...base].reverse()]) {
      const f = kid(e, 'solidFill')
      if (f) return color(f, ctx)
    }
    const ref = kid(kid(sp, 'style'), 'fontRef')
    if (ref?.children.length) return color(ref, ctx)
    const tx = ctx.master.scheme.get(attr(ctx.master.clrMap, 'tx1') ?? 'dk1')
    return tx ? baseColor(tx, ctx) : hex('000000')
  }

  private styleRun(span: HTMLElement, rPr: Element | null, base: Element[], sp: Element | null, ctx: Ctx, scale: number, bold: boolean): void {
    const chain = [rPr, ...[...base].reverse()]
    const value = (name: string): string | null => {
      for (const e of chain) {
        const v = attr(e, name)
        if (v !== null) return v
      }
      return null
    }
    const font = (n: string): string | null => {
      for (const e of chain) {
        const v = attr(kid(e, n), 'typeface')
        if (v) return v
      }
      return null
    }
    span.style.fontSize = `${this.runSize(rPr, base) * scale * (96 / 72)}px`
    span.style.color = css(this.runColor(rPr, base, sp, ctx))
    if (value('b') === '1' || bold) span.style.fontWeight = '700'
    if (value('i') === '1') span.style.fontStyle = 'italic'
    const u = value('u')
    const strike = value('strike')
    const lines = [u && u !== 'none' ? 'underline' : '', strike && strike !== 'noStrike' ? 'line-through' : ''].filter(Boolean)
    if (lines.length) span.style.textDecoration = lines.join(' ')
    if (value('cap') === 'all') span.style.textTransform = 'uppercase'
    const spc = value('spc')
    if (spc) span.style.letterSpacing = `${(Number(spc) / 100) * (96 / 72)}px`
    const baseline = value('baseline')
    if (baseline && baseline !== '0') {
      span.style.verticalAlign = Number(baseline) > 0 ? 'super' : 'sub'
      span.style.fontSize = `${this.runSize(rPr, base) * scale * (96 / 72) * 0.66}px`
    }
    const resolve = (f: string | null): string | null => {
      if (!f) return null
      if (f.startsWith('+mj')) return ctx.master.major
      if (f.startsWith('+mn')) return ctx.master.minor
      return f
    }
    const faces = [resolve(font('latin')), resolve(font('ea'))].filter(Boolean)
    const family = faces.length ? faces.join('","') : ctx.master.minor
    if (family) span.style.fontFamily = `"${family.replace(/\\/g, '')}",${FALLBACK_FONTS}`
  }
}

function gradientStops(grad: Element, ctx: Ctx): { pos: number; c: string }[] {
  return kids(kid(grad, 'gsLst'), 'gs')
    .map((g) => ({ pos: (num(g, 'pos') ?? 0) / 1000, c: css(color(g, ctx)) }))
    .sort((a, b) => a.pos - b.pos)
}

function gradientCss(grad: Element, ctx: Ctx): string {
  const stops = gradientStops(grad, ctx)
  const ang = ((num(kid(grad, 'lin'), 'ang') ?? 0) / 60000 + 90) % 360
  return `linear-gradient(${ang}deg,${stops.map((s) => `${s.c} ${s.pos}%`).join(',')})`
}

/** SVG paths take one paint here, so a gradient on a non-rectangular shape shows its middle stop. */
function gradientSolid(grad: Element, ctx: Ctx): string {
  const stops = gradientStops(grad, ctx)
  return stops[Math.floor(stops.length / 2)]?.c ?? ''
}
