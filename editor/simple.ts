// Word and Excel previews. These show content, not page layout. All file text goes through textContent.
import { attr, desc, descs, imageUrl, kid, kids, num, parseXml, readRels, relId } from './xml'
import type { Zip } from './zip'

const MAX_ROWS = 2000

export async function renderDocx(zip: Zip, host: HTMLElement): Promise<void> {
  const part = 'word/document.xml'
  const doc = parseXml(await zip.text(part))
  const rels = await readRels(zip, part)
  const images = new Map<string, string>()
  const page = document.createElement('div')
  page.style.cssText = 'box-sizing:border-box;max-width:820px;margin:16px auto;padding:48px 56px;background:#fff;color:#111;box-shadow:0 1px 6px rgba(0,0,0,.25);font:15px/1.7 "Yu Gothic UI","Meiryo",sans-serif'

  const paragraph = async (p: Element): Promise<HTMLElement> => {
    const pPr = kid(p, 'pPr')
    const style = attr(kid(pPr, 'pStyle'), 'val') ?? ''
    const heading = /(?:heading|見出し)\s*(\d)/i.exec(style)
    const el = document.createElement(heading ? (`h${Math.min(Number(heading[1]) + 1, 6)}` as 'h2') : 'p')
    el.style.margin = heading ? '1.1em 0 .4em' : '0 0 .5em'
    const jc = attr(kid(pPr, 'jc'), 'val')
    if (jc === 'center' || jc === 'right') el.style.textAlign = jc
    if (kid(pPr, 'numPr')) {
      el.style.marginLeft = `${(num(kid(kid(pPr, 'numPr'), 'ilvl'), 'val') ?? 0) * 20 + 20}px`
      el.append('• ')
    }
    for (const r of descs(p, 'r')) {
      const rPr = kid(r, 'rPr')
      const span = document.createElement('span')
      if (kid(rPr, 'b')) span.style.fontWeight = '700'
      if (kid(rPr, 'i')) span.style.fontStyle = 'italic'
      if (kid(rPr, 'u')) span.style.textDecoration = 'underline'
      const clr = attr(kid(rPr, 'color'), 'val')
      if (clr && /^[0-9a-f]{6}$/i.test(clr)) span.style.color = `#${clr}`
      const sz = num(kid(rPr, 'sz'), 'val')
      if (sz) span.style.fontSize = `${(sz / 2) * (96 / 72)}px`
      for (const c of Array.from(r.children)) {
        if (c.localName === 't') span.append(c.textContent ?? '')
        else if (c.localName === 'tab') span.append('\t')
        else if (c.localName === 'br') span.append(document.createElement('br'))
        else if (c.localName === 'drawing' || c.localName === 'pict') {
          const blip = desc(c, 'blip')
          const rel = rels.get(attr(blip, 'embed') ?? '')
          const url = rel && !rel.external ? await imageUrl(zip, rel.target, images) : null
          if (url) {
            const img = document.createElement('img')
            img.src = url
            img.style.cssText = 'max-width:100%;display:block;margin:8px 0'
            span.append(img)
          }
        }
      }
      el.append(span)
    }
    return el
  }

  const table = async (t: Element): Promise<HTMLElement> => {
    const el = document.createElement('table')
    el.style.cssText = 'border-collapse:collapse;width:100%;margin:10px 0;font-size:13px'
    for (const tr of kids(t, 'tr')) {
      const row = document.createElement('tr')
      for (const tc of kids(tr, 'tc')) {
        const td = document.createElement('td')
        td.style.cssText = 'border:1px solid #bbb;padding:4px 8px;vertical-align:top'
        const span = num(kid(kid(tc, 'tcPr'), 'gridSpan'), 'val')
        if (span) td.colSpan = span
        const fill = attr(kid(kid(tc, 'tcPr'), 'shd'), 'fill')
        if (fill && /^[0-9a-f]{6}$/i.test(fill)) td.style.background = `#${fill}`
        for (const p of kids(tc, 'p')) td.append(await paragraph(p))
        row.append(td)
      }
      el.append(row)
    }
    return el
  }

  for (const c of Array.from(desc(doc, 'body')?.children ?? [])) {
    if (c.localName === 'p') page.append(await paragraph(c))
    else if (c.localName === 'tbl') page.append(await table(c))
  }
  host.append(page)
}

const colIndex = (ref: string): number => {
  let n = 0
  for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64
  return n - 1
}

export async function renderXlsx(zip: Zip, host: HTMLElement): Promise<void> {
  const book = parseXml(await zip.text('xl/workbook.xml'))
  const rels = await readRels(zip, 'xl/workbook.xml')
  const strings: string[] = []
  if (zip.has('xl/sharedStrings.xml')) {
    const s = parseXml(await zip.text('xl/sharedStrings.xml'))
    for (const si of kids(s.documentElement, 'si')) strings.push(richText(si))
  }
  const dates = zip.has('xl/styles.xml') ? dateStyles(parseXml(await zip.text('xl/styles.xml'))) : new Set<number>()
  const sheets = descs(book, 'sheet')
    .map((s) => ({ name: attr(s, 'name') ?? '', part: rels.get(relId(s) ?? '')?.target ?? '', hidden: attr(s, 'state') === 'hidden' }))
    .filter((s) => zip.has(s.part))
  const tabs = document.createElement('div')
  tabs.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;padding:8px 12px;position:sticky;top:44px;z-index:2;background:var(--orca-background,#fff)'
  const view = document.createElement('div')
  view.style.cssText = 'padding:0 12px 16px;overflow:auto'
  host.append(tabs, view)

  const show = async (i: number): Promise<void> => {
    Array.from(tabs.children).forEach((b, j) => ((b as HTMLElement).style.fontWeight = i === j ? '700' : '400'))
    const doc = parseXml(await zip.text(sheets[i].part))
    const table = document.createElement('table')
    table.style.cssText = 'border-collapse:collapse;font:12px "Yu Gothic UI","Meiryo",sans-serif;color:var(--orca-foreground,#111)'
    const rows = descs(doc, 'row')
    for (const r of rows.slice(0, MAX_ROWS)) {
      const tr = document.createElement('tr')
      const head = document.createElement('th')
      head.textContent = attr(r, 'r') ?? ''
      head.style.cssText = 'padding:2px 6px;font-weight:400;opacity:.55;text-align:right'
      tr.append(head)
      let col = 0
      for (const c of kids(r, 'c')) {
        const target = colIndex(attr(c, 'r') ?? '')
        for (; col < target; col++) tr.append(cell(''))
        const type = attr(c, 't')
        const v = kid(c, 'v')?.textContent ?? ''
        const text = type === 's' ? (strings[Number(v)] ?? '') : type === 'inlineStr' ? richText(kid(c, 'is')) : formatNumber(v, type, dates.has(num(c, 's') ?? -1))
        tr.append(cell(text))
        col++
      }
      table.append(tr)
    }
    view.replaceChildren(table)
    if (rows.length > MAX_ROWS) {
      const note = document.createElement('p')
      note.textContent = `先頭 ${MAX_ROWS} 行だけ表示しています（全 ${rows.length} 行）`
      view.append(note)
    }
  }

  sheets.forEach((s, i) => {
    const b = document.createElement('button')
    b.textContent = s.hidden ? `${s.name}（非表示）` : s.name
    b.style.cssText = 'padding:3px 10px;border:1px solid var(--orca-border,#ccc);border-radius:4px;background:transparent;color:inherit;cursor:pointer'
    b.addEventListener('click', () => void show(i))
    tabs.append(b)
  })
  if (sheets.length) await show(0)
}

/** Shared and inline strings hold furigana in `rPh`, which is not part of the visible text. */
function richText(si: Element | null): string {
  let out = ''
  for (const c of Array.from(si?.children ?? [])) {
    if (c.localName === 't') out += c.textContent ?? ''
    else if (c.localName === 'r') out += kid(c, 't')?.textContent ?? ''
  }
  return out
}

/** Style indexes whose number format shows a date. Built-in ids per ECMA-376 18.8.30. */
function dateStyles(styles: Document): Set<number> {
  const custom = new Set<number>()
  for (const f of descs(styles, 'numFmt')) {
    const code = (attr(f, 'formatCode') ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')
    if (/[ymd]/i.test(code)) custom.add(num(f, 'numFmtId') ?? -1)
  }
  const out = new Set<number>()
  kids(desc(styles, 'cellXfs'), 'xf').forEach((xf, i) => {
    const id = num(xf, 'numFmtId') ?? 0
    if ((id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (id >= 50 && id <= 58) || custom.has(id)) out.add(i)
  })
  return out
}

function formatNumber(v: string, type: string | null, isDate: boolean): string {
  if (type !== null && type !== 'n') return v
  const n = Number(v)
  if (v === '' || !Number.isFinite(n)) return v
  if (isDate && n > 0) return new Date(Date.UTC(1899, 11, 30) + n * 86400000).toISOString().slice(0, 10)
  return String(Number(n.toPrecision(12)))
}

function cell(text: string): HTMLElement {
  const td = document.createElement('td')
  td.textContent = text
  td.style.cssText = 'border:1px solid rgba(128,128,128,.35);padding:2px 6px;max-width:320px;white-space:pre-wrap;vertical-align:top'
  return td
}
