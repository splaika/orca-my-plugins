// The owner's own marks on items, kept in the plugin's storage: removed from the list ("hidden")
// and renamed ("titles"). Pure helpers; the worker reads/writes storage and serialises writes.
import type { Item } from './types.ts'

export const MAX_HIDDEN = 5000
export const MAX_TITLES = 2000
export const MAX_TITLE_LEN = 200

/** Storage value -> list of keys (anything else is dropped). */
export function asKeys(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 500) : []
}

/** Storage value -> key -> title map (anything else is dropped). */
export function asTitles(v: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out
  for (const [k, t] of Object.entries(v as Record<string, unknown>)) {
    if (typeof t !== 'string' || !k || k.length > 500) continue
    const n = cleanTitle(t)
    if (n) out[k] = n
  }
  return out
}

/** One line, no control characters, trimmed and capped. '' means "back to the original". */
export function cleanTitle(t: unknown): string {
  return String(t ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TITLE_LEN)
}

/** Adds (newest last, capped) or removes `key`. */
export function setHidden(list: string[], key: string, hidden: boolean): string[] {
  const rest = list.filter((k) => k !== key)
  return hidden ? [...rest, key].slice(-MAX_HIDDEN) : rest
}

/** Sets or clears the owner's title for `key`. A title equal to the original clears it too. */
export function setTitle(
  titles: Record<string, string>,
  key: string,
  title: string,
  original?: string
): Record<string, string> {
  const next: Record<string, string> = { ...titles }
  delete next[key]
  const t = cleanTitle(title)
  if (t && t !== original) next[key] = t
  const keys = Object.keys(next)
  // Oldest-set first (insertion order); drop the oldest beyond the cap.
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_TITLES))) delete next[k]
  return next
}

/** Items with the owner's titles applied; the found title moves to `originalTitle`. */
export function applyTitles(items: Item[], titles: Record<string, string>): Item[] {
  if (Object.keys(titles).length === 0) return items
  return items.map((i) => {
    const t = titles[i.key]
    return t && t !== i.title ? { ...i, title: t, originalTitle: i.title } : i
  })
}

export const MAX_OPEN_URLS = 2000
export const MAX_URL_LEN = 2000

/**
 * The owner's own "open this instead" address: only an absolute http:// or https:// URL without
 * spaces, control characters or user:password. Anything else (or empty) gives '' = "back to the original".
 */
export function cleanOpenUrl(v: unknown): string {
  const s = String(v ?? '').trim()
  if (!s || s.length > MAX_URL_LEN || /[\s\u0000-\u001f\u007f"<>\^`{|}]/.test(s)) return ''
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return ''
  }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || !u.hostname || u.username || u.password) return ''
  return u.href
}

/** Storage value -> key -> open-URL map (anything not a clean http(s) URL is dropped). */
export function asOpenUrls(v: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out
  for (const [k, u] of Object.entries(v as Record<string, unknown>)) {
    if (!k || k.length > 500) continue
    const n = cleanOpenUrl(u)
    if (n) out[k] = n
  }
  return out
}

/** Sets or clears the owner's open-URL for `key`. Empty, not http(s), or equal to the original clears it. */
export function setOpenUrl(
  urls: Record<string, string>,
  key: string,
  url: string,
  original?: string
): Record<string, string> {
  const next: Record<string, string> = { ...urls }
  delete next[key]
  const u = cleanOpenUrl(url)
  if (u && u !== original) next[key] = u
  const keys = Object.keys(next)
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_OPEN_URLS))) delete next[k]
  return next
}

/** Items with the owner's open-URL set as `openUrl`; `url` stays the original address. */
export function applyOpenUrls(items: Item[], urls: Record<string, string>): Item[] {
  if (Object.keys(urls).length === 0) return items
  return items.map((i) => {
    const u = urls[i.key]
    return u && u !== i.url ? { ...i, openUrl: u } : i
  })
}
