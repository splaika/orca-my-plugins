// The owner's own actions across every bot: what each bot is waiting on the owner for,
// with the bot and the chat it came from. Read on open and on the refresh button.
import {
  atom,
  Badge,
  Box,
  Callout,
  derived,
  EmptyState,
  Heading,
  IconButton,
  Link,
  plugin,
  read,
  RelativeTime,
  Row,
  Select,
  set,
  Spinner,
  Stack,
  Text,
  type PanelContext
} from 'orca'
import type { ActionsAnswer, OwnerAction } from './protocol'

/** Untouched this long reads as stale. */
const STALE_MS = 3 * 24 * 60 * 60 * 1000
const ALL = '__all__'

const answer = atom<ActionsAnswer | null>(null)
const loading = atom(false)
const loadError = atom<string | null>(null)
const notice = atom<string | null>(null)
const botFilter = atom('botFilter', ALL, { persist: 'plugin' })
const order = atom<'new' | 'old'>('order', 'new', { persist: 'plugin' })

const visibleActions = derived<OwnerAction[]>(() => {
  const a = read(answer)
  if (!a) return []
  const bot = read(botFilter)
  const dir = read(order) === 'new' ? -1 : 1
  return a.actions
    .filter((x) => bot === ALL || x.bot === bot)
    .slice()
    .sort((x, y) => dir * (x.updatedAt - y.updatedAt))
})

export async function refresh(): Promise<void> {
  set(loading, true)
  set(notice, null)
  try {
    set(answer, await plugin.request('actions.list', undefined, { timeoutMs: 90_000 }))
    set(loadError, null)
  } catch (error) {
    set(loadError, error instanceof Error ? error.message : String(error))
  } finally {
    set(loading, false)
  }
}

async function openSource(action: OwnerAction): Promise<void> {
  if (!action.chat) return
  set(notice, null)
  const r = await plugin.request('actions.openChat', { bot: action.bot, chatId: action.chat.id })
  if (!r.opened) set(notice, `会話を開けませんでした（${action.bot}）：${r.message ?? ''}`)
}

export function setup(_ctx: PanelContext): void {
  void refresh()
}

function chatLabel(action: OwnerAction): string {
  if (!action.chat) return '会話なし'
  if (action.chat.kind === 'home') return 'ホーム'
  return action.chat.title || '（無題の会話）'
}

function ActionRow({ action, now }: { action: OwnerAction; now: number }) {
  const stale = now - action.updatedAt > STALE_MS
  return (
    <Box border radius="md" padding="sm" background="card">
      <Stack gap="xs">
        <Row gap="xs" wrap>
          <Badge tone="accent">{action.bot}</Badge>
          <Text size="xs" muted>
            #{action.number}
          </Text>
          <Text size="xs" muted>
            <RelativeTime at={action.updatedAt} />
          </Text>
          {stale ? <Badge tone="warning">3日以上</Badge> : null}
        </Row>
        <Text weight="semibold">
          {action.chat ? <Link onPress={() => openSource(action)}>{action.title}</Link> : action.title}
        </Text>
        {action.question ? <Text size="sm">{action.question}</Text> : null}
        {action.decisions.map((d) => (
          <Stack gap="none">
            {d.question ? <Text size="sm" weight="medium">{`問い：${d.question}`}</Text> : null}
            {d.options.length ? <Text size="xs" muted>{`選択肢：${d.options.join(" ／ ")}`}</Text> : null}
          </Stack>
        ))}
        <Row gap="xs" align="center" justify="between">
          <Text size="xs" muted truncate>
            {`会話：${chatLabel(action)}`}
          </Text>
          {action.chat ? (
            <IconButton
              icon="open-external"
              label="会話を開く"
              tooltip="この会話を開く"
              size="xs"
              variant="ghost"
              onPress={() => openSource(action)}
            />
          ) : null}
        </Row>
      </Stack>
    </Box>
  )
}

export default function Panel() {
  const a = read(answer)
  const busy = read(loading)
  const error = read(loadError)
  const msg = read(notice)
  const rows = read(visibleActions)
  const bots = a?.bots ?? []
  const total = a?.actions.length ?? 0
  const now = a?.fetchedAt ?? Date.now()
  const countByBot = (bot: string) => a?.actions.filter((x) => x.bot === bot).length ?? 0
  return (
    <Stack gap="sm">
      <Row justify="between" align="center">
        <Row gap="xs" align="center">
          <Heading level={2}>あなた待ち</Heading>
          <Badge tone={total > 0 ? 'warning' : 'success'}>{a ? String(total) : '-'}</Badge>
        </Row>
        <Row gap="xs" align="center">
          {busy ? <Spinner label="読み込み中" labelHidden /> : null}
          <IconButton icon="refresh" label="更新" tooltip="今の状態を読み直す" disabled={busy} onPress={refresh} />
        </Row>
      </Row>
      {a ? (
        <Text size="xs" muted>
          {bots.length} 体の Bot を確認・<RelativeTime at={a.fetchedAt} />
        </Text>
      ) : null}
      <Row gap="xs" wrap>
        <Box grow minWidth={120}>
          <Select
            label="Bot"
            labelHidden
            value={read(botFilter)}
            options={[
              { value: ALL, label: `すべての Bot（${total}）` },
              ...bots.map((b) => ({ value: b, label: `${b}（${countByBot(b)}）` }))
            ]}
            onChange={(v) => set(botFilter, v)}
          />
        </Box>
        <Box grow minWidth={120}>
          <Select
            label="並び順"
            labelHidden
            value={read(order)}
            options={[
              { value: 'new', label: '新しい順' },
              { value: 'old', label: '古い順' }
            ]}
            onChange={(v) => set(order, v === 'old' ? 'old' : 'new')}
          />
        </Box>
      </Row>
      {error ? (
        <Callout tone="danger" title="読み込めませんでした">
          <Text size="sm">{error}</Text>
        </Callout>
      ) : null}
      {msg ? (
        <Callout tone="warning">
          <Text size="sm">{msg}</Text>
        </Callout>
      ) : null}
      {a && a.failures.length ? (
        <Callout tone="warning" title="読めなかった Bot">
          <Text size="sm">{a.failures.map((f) => `${f.bot}：${f.message}`).join('\n')}</Text>
        </Callout>
      ) : null}
      {!a && busy ? <Spinner label="Bot の項目を読み込み中" /> : null}
      {a && rows.length === 0 ? (
        <EmptyState icon="check" title="あなた待ちはありません" description="どの Bot も、今はあなたを待っていません。" />
      ) : null}
      {rows.map((action) => (
        <ActionRow action={action} now={now} />
      ))}
    </Stack>
  )
}
