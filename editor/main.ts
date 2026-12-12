// Entry point. This editor is read-only: it never calls orca.document.applyEdit.
import { Deck } from './pptx'
import { renderDocx, renderXlsx } from './simple'
import { Zip } from './zip'

declare const orca: any

const body = document.body
body.style.cssText = 'margin:0;background:var(--orca-background,#1e1e1e);color:var(--orca-foreground,#ddd);font:13px "Yu Gothic UI","Meiryo",sans-serif'

const bar = document.createElement('div')
bar.style.cssText = 'position:sticky;top:0;z-index:3;display:flex;align-items:center;gap:8px;height:44px;box-sizing:border-box;padding:0 12px;background:var(--orca-background,#1e1e1e);border-bottom:1px solid var(--orca-border,#444)'
const label = document.createElement('span')
label.textContent = '読み込み中…'
label.style.flex = '1'
bar.append(label)
const content = document.createElement('div')
body.append(bar, content)

function fail(message: string): void {
  label.textContent = '表示できませんでした'
  const p = document.createElement('p')
  p.style.cssText = 'padding:16px;white-space:pre-wrap'
  p.textContent = message
  content.replaceChildren(p)
}

function describe(v: any): string {
  const name = Object.prototype.toString.call(v)
  if (typeof v === 'string') return `string(${v.length}) ${v.slice(0, 24)}`
  if (v && typeof v === 'object') return `${name} keys=${Object.keys(v).slice(0, 8).join(',')} byteLength=${v.byteLength} length=${v.length}`
  return `${name} ${String(v)}`
}

function toBytes(v: any): Uint8Array | null {
  // Frames can hand back buffers from another realm, where instanceof is false.
  const tag = Object.prototype.toString.call(v)
  if (tag === '[object Uint8Array]') return v
  if (tag === '[object ArrayBuffer]') return new Uint8Array(v)
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength)
  if (Array.isArray(v)) return Uint8Array.from(v)
  if (typeof v === 'string' && v.length > 0) {
    const raw = atob(v.replace(/^data:[^,]*,/, ''))
    const out = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
    return out
  }
  return null
}

/** A bytes document arrives as `{ content: { kind: 'bytes', bytes } }`. */
const bytesOf = (doc: any): Uint8Array | null => toBytes(doc?.content?.bytes)

function button(text: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button')
  b.textContent = text
  b.style.cssText = 'padding:3px 10px;border:1px solid var(--orca-border,#555);border-radius:4px;background:transparent;color:inherit;cursor:pointer;font:inherit'
  b.addEventListener('click', onClick)
  return b
}

async function showDeck(zip: Zip): Promise<void> {
  const deck = new Deck(zip)
  await deck.open()
  const total = deck.slidePaths.length
  let grid = false
  const list = document.createElement('div')
  const frames: { outer: HTMLElement; holder: HTMLElement; done: boolean; status: HTMLElement }[] = []

  const layout = (): void => {
    list.style.cssText = grid
      ? 'display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px;padding:12px'
      : 'display:flex;flex-direction:column;gap:14px;padding:14px;max-width:1280px;margin:0 auto'
    for (const f of frames) fit(f)
  }

  const fit = (f: { outer: HTMLElement; holder: HTMLElement }): void => {
    const w = f.outer.clientWidth
    if (!w) return
    f.holder.style.transform = `scale(${w / deck.width})`
    f.outer.style.height = `${(w * deck.height) / deck.width}px`
  }

  const draw = async (i: number): Promise<void> => {
    const f = frames[i]
    if (f.done) return
    f.done = true
    f.status.textContent = ' 描画中…'
    try {
      const r = await deck.render(i, (el) => f.holder.replaceChildren(el))
      f.status.textContent = ''
      if (r.hidden) f.outer.style.opacity = '.55'
      if (r.notes) {
        const n = document.createElement('details')
        n.style.cssText = 'margin-top:4px;opacity:.85'
        const s = document.createElement('summary')
        s.textContent = 'ノート'
        s.style.cursor = 'pointer'
        const t = document.createElement('div')
        t.style.cssText = 'white-space:pre-wrap;padding:4px 8px'
        t.textContent = r.notes
        n.append(s, t)
        f.outer.parentElement?.append(n)
      }
    } catch (e) {
      console.error(`slide ${i + 1} failed`, e)
      f.status.textContent = ' 描画エラー'
      f.holder.textContent = `スライド ${i + 1} を描画できませんでした: ${String(e)}`
    }
  }

  const seen = new IntersectionObserver(
    (items) => {
      for (const it of items) {
        const i = Number((it.target as HTMLElement).dataset.i)
        if (it.isIntersecting) {
          void draw(i)
          if (!grid) label.textContent = `${i + 1} / ${total} 枚`
        }
      }
    },
    { rootMargin: '300px' }
  )

  for (let i = 0; i < total; i++) {
    const wrap = document.createElement('div')
    const num = document.createElement('div')
    num.textContent = String(i + 1)
    num.style.cssText = 'font-size:11px;opacity:.6;margin-bottom:2px'
    const status = document.createElement('span')
    num.append(status)
    const outer = document.createElement('div')
    outer.dataset.i = String(i)
    outer.style.cssText = 'position:relative;overflow:hidden;background:#fff;box-shadow:0 1px 5px rgba(0,0,0,.35)'
    const holder = document.createElement('div')
    holder.style.cssText = `position:absolute;left:0;top:0;width:${deck.width}px;height:${deck.height}px;transform-origin:0 0`
    outer.append(holder)
    wrap.append(num, outer)
    list.append(wrap)
    frames.push({ outer, holder, done: false, status })
    seen.observe(outer)
  }
  content.replaceChildren(list)
  label.textContent = `全 ${total} 枚`
  bar.append(button('一覧 / 1列', () => {
    grid = !grid
    layout()
  }))
  layout()
  let pending = 0
  new ResizeObserver(() => {
    cancelAnimationFrame(pending)
    pending = requestAnimationFrame(() => frames.forEach(fit))
  }).observe(list)
}

async function main(): Promise<void> {
  const host = orca?.document
  if (!host) throw new Error('this file runs as a custom editor')
  const doc = await host.get()
  const data = bytesOf(doc)
  if (!data) {
    orca.log?.(`office-viewer: unknown document keys ${Object.keys(doc ?? {}).join(',')}`)
    throw new Error(`ファイルの中身を受け取れませんでした\nfileType=${doc?.fileType}\ncontent=${describe(doc?.content?.bytes ?? doc?.content)}`)
  }
  const zip = new Zip(data)
  if (zip.has('ppt/presentation.xml')) await showDeck(zip)
  else if (zip.has('word/document.xml')) {
    label.textContent = 'Word（本文のプレビュー）'
    await renderDocx(zip, content)
  } else if (zip.has('xl/workbook.xml')) {
    label.textContent = 'Excel（値のプレビュー）'
    await renderXlsx(zip, content)
  } else throw new Error('対応していない形式です')
}

main().catch((e) => {
  orca?.log?.(`office-viewer: ${String(e)}`)
  fail(String(e?.message ?? e))
})
