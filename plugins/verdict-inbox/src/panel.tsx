// One input: paste URLs, press Enter, and each is queued for Curator, whose 5-minute automation
// judges them in one fixed chat. Below it, what was queued lately. Plain on purpose: no boxes or rules.
import {
  atom,
  Box,
  Button,
  Input,
  Link,
  plugin,
  read,
  RelativeTime,
  Row,
  set,
  Spinner,
  Stack,
  Text,
  type PanelContext
} from 'orca'
import type { InboxState, SendResult } from './protocol'

type Note = { tone: 'success' | 'warning' | 'danger' | 'neutral'; text: string }

const state = atom<InboxState | null>(null)
const draft = atom('')
const sending = atom(false)
/** What the last send, save or open did, in a few short lines. */
const notes = atom<Note[]>([])

function hostOf(url: string): string {
  const m = /^https?:\/\/([^/?#]+)/i.exec(url)
  return m ? m[1] : url
}

/** The URL without its scheme, so the row starts with what tells pages apart. */
function shortUrl(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/$/, '')
}

const clock = (at: number) => {
  const d = new Date(at)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}`
}

export function notesFor(r: SendResult): Note[] {
  const out: Note[] = []
  if (r.sent.length) {
    const n = r.sent.length > 1 ? `${r.sent.length} 件を` : ''
    out.push({ tone: 'success', text: `${n}受け付けました。5分以内に判定の会話に返事が出ます` })
  }
  for (const d of r.duplicates) {
    out.push({ tone: 'neutral', text: `${clock(d.sentAt)} に受け付け済みなので、もう一度は入れませんでした：${hostOf(d.url)}` })
  }
  if (r.invalid.length) {
    out.push({ tone: 'warning', text: `URL ではないので入れませんでした：${r.invalid.slice(0, 3).join(' ')}` })
  }
  for (const f of r.failed) out.push({ tone: 'danger', text: `受け付けられませんでした（${hostOf(f.url)}）：${f.message}` })
  if (!out.length) out.push({ tone: 'neutral', text: 'http(s) の URL を貼ってください' })
  return out
}

async function submit(value?: string): Promise<void> {
  const text = (typeof value === 'string' ? value : read(draft)).trim()
  if (!text || read(sending)) return
  set(sending, true)
  set(notes, [])
  try {
    const r = await plugin.request('inbox.send', { text }, { timeoutMs: 120_000 })
    set(state, r)
    set(notes, notesFor(r))
    // Keep only what did not go, so it can be sent again.
    set(draft, r.failed.map((f) => f.url).join(' '))
  } catch (error) {
    set(notes, [{ tone: 'danger', text: `受け付けられませんでした：${error instanceof Error ? error.message : String(error)}` }])
  } finally {
    set(sending, false)
  }
}

async function openChat(): Promise<void> {
  const r = await plugin.request('inbox.openChat')
  if (!r.opened) set(notes, [{ tone: 'warning', text: `会話を開けませんでした：${r.message ?? ''}` }])
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('inbox.changed', (s) => set(state, s)))
  void plugin.request('inbox.state').then((s) => set(state, s))
}

export default function Panel() {
  const s = read(state)
  const busy = read(sending)
  const lines = read(notes)
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Row gap="xs" align="center">
          <Box grow minWidth={0}>
            <Input
              label="判定してほしい URL"
              labelHidden
              placeholder="URL を貼って Enter（いくつでも）"
              value={read(draft)}
              disabled={busy}
              onChange={(v) => set(draft, v)}
              onSubmit={submit}
            />
          </Box>
          <Button variant="solid" disabled={busy || !read(draft).trim()} onPress={() => submit()}>
            送る
          </Button>
        </Row>
        {busy ? <Spinner label="受け付けています" /> : null}
        {lines.map((n) => (
          <Text size="sm" tone={n.tone} muted={n.tone === 'neutral'}>
            {n.text}
          </Text>
        ))}
      </Stack>

      {s ? (
        <Text size="xs" muted>
          5分ごとに {s.bot} が「判定の受付箱」の会話で判定します・<Link onPress={openChat}>会話を開く</Link>
        </Text>
      ) : null}

      <Stack gap="sm">
        <Text size="sm" weight="medium">
          受け付けた URL（新しい順・{s ? s.history.length : 0} 件）
        </Text>
        {s && s.history.length === 0 ? (
          <Text size="sm" muted>
            まだありません
          </Text>
        ) : null}
        {(s?.history ?? []).map((h) => (
          <Stack gap="none">
            <Text size="sm" truncate>
              <Link href={h.url}>{shortUrl(h.url)}</Link>
            </Text>
            <Text size="xs" muted>
              {clock(h.sentAt)}・<RelativeTime at={h.sentAt} />
            </Text>
          </Stack>
        ))}
      </Stack>
    </Stack>
  )
}
