// What the inbox does, apart from Orca: read URLs out of pasted text, drop ones accepted in the
// last 24 hours, and append each new one as a line to the queue file. Curator's automation reads
// that file every 5 minutes in one fixed chat and judges the URLs there. The queue writer and the
// store are passed in, so tests answer without touching disk or a running Orca.
import type { InboxState, SendResult, SentEntry } from './protocol'

export const BOT = 'Curator'
/** The chat Curator's 5-minute automation runs in; only used to open it. */
export const DEFAULT_CHAT_ID = 'ba9f59a7-9a67-4ae9-9585-1da0d3d5cda1'
export const DAY_MS = 24 * 60 * 60 * 1000
export const HISTORY_SHOWN = 20
/** Kept in storage: enough to dedupe a busy day; only the newest HISTORY_SHOWN are shown. */
const HISTORY_KEPT = 200

/** Appends one JSON line to the queue file. */
export type QueueWriter = (line: string) => Promise<void>
/** Runs `orca <args>` and answers its parsed --json output (only to open the chat). */
export type OrcaRunner = (args: string[]) => Promise<unknown>

export type InboxStore = {
  getChatId(): Promise<string>
  getHistory(): Promise<SentEntry[]>
  setHistory(entries: SentEntry[]): Promise<void>
}

type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

/** The same page written two ways compares equal: no fragment, lower-case host. */
export function normalizeUrl(url: string): string {
  const u = new URL(url)
  u.hash = ''
  return u.href
}

function httpUrl(word: string): URL | null {
  try {
    const u = new URL(word)
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname ? u : null
  } catch {
    return null
  }
}

/** Splits pasted text on whitespace (and 、，,) into http(s) URLs, in order without repeats,
 *  and the words that are not. Brackets and quotes around a URL are dropped. */
export function parseUrls(text: string): { urls: string[]; invalid: string[] } {
  const urls: string[] = []
  const invalid: string[] = []
  const seen = new Set<string>()
  for (const raw of text.split(/[\s、，,]+/u)) {
    const word = raw.replace(/^[<(「『"']+|[>)」』"'。]+$/gu, '')
    if (!word) continue
    const url = httpUrl(word)
    if (!url) {
      invalid.push(word)
      continue
    }
    const key = normalizeUrl(url.href)
    if (seen.has(key)) continue
    seen.add(key)
    urls.push(url.href)
  }
  return { urls, invalid }
}

export async function stateOf(store: InboxStore): Promise<InboxState> {
  const [chatId, history] = await Promise.all([store.getChatId(), store.getHistory()])
  return { bot: BOT, chatId, history: history.slice(0, HISTORY_SHOWN) }
}

/** Appends each new URL in `text` to the queue as {"url","at"}, one line per URL. */
export async function addText(
  write: QueueWriter,
  store: InboxStore,
  text: string,
  now = Date.now()
): Promise<SendResult> {
  const { urls, invalid } = parseUrls(text)
  let history = await store.getHistory()
  const recent = new Map<string, number>()
  for (const h of history) {
    if (now - h.sentAt >= DAY_MS) continue
    const key = normalizeUrl(h.url)
    recent.set(key, Math.max(recent.get(key) ?? 0, h.sentAt))
  }

  const sent: string[] = []
  const duplicates: SendResult['duplicates'] = []
  const failed: SendResult['failed'] = []

  for (const url of urls) {
    const last = recent.get(normalizeUrl(url))
    if (last !== undefined) {
      duplicates.push({ url, sentAt: last })
      continue
    }
    try {
      await write(JSON.stringify({ url, at: new Date(now).toISOString() }))
      history = [{ url, sentAt: now }, ...history].slice(0, HISTORY_KEPT)
      await store.setHistory(history)
      recent.set(normalizeUrl(url), now)
      sent.push(url)
    } catch (error) {
      failed.push({ url, message: error instanceof Error ? error.message : String(error) })
    }
  }
  return { ...(await stateOf(store)), sent, duplicates, invalid, failed }
}

export async function openChat(run: OrcaRunner, chatId: string): Promise<{ opened: boolean; message?: string }> {
  try {
    const a = obj(await run(['bot', 'chats', 'open', chatId, '--bot', BOT, '--focus', '--json']))
    if (a.ok === false) throw new Error(str(obj(a.error).message) || '開けませんでした')
    return { opened: true }
  } catch (error) {
    return { opened: false, message: error instanceof Error ? error.message : String(error) }
  }
}
