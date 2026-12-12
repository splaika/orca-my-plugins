// Reads every bot's needs-you items through the orca CLI. The runner is passed in so tests
// can answer without a running Orca.
import type { ActionsAnswer, Decision, OwnerAction } from './protocol'

/** Runs `orca <args>` and answers its parsed --json output. */
export type OrcaRunner = (args: string[]) => Promise<unknown>

type Json = Record<string, unknown>

function obj(value: unknown): Json {
  return value && typeof value === 'object' ? (value as Json) : {}
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** The `result` of an ok answer; throws the CLI's own message otherwise. */
function result(answer: unknown): Json {
  const a = obj(answer)
  if (a.ok === false) throw new Error(str(obj(a.error).message) || 'orca の呼び出しに失敗しました')
  return obj(a.result)
}

function decisionsOf(question: Json): Decision[] {
  const list = Array.isArray(question.decisions) ? question.decisions : []
  return list.map((d) => {
    const o = obj(d)
    const replies = Array.isArray(o.replies) ? o.replies : []
    return { question: str(o.question), options: replies.map((r) => str(obj(r).label)).filter(Boolean) }
  })
}

export function toAction(bot: string, raw: unknown): OwnerAction {
  const item = obj(raw)
  const q = item.question ? obj(item.question) : null
  const chat = item.chat ? obj(item.chat) : null
  const number = num(item.number)
  return {
    key: `${bot}#${number}`,
    bot,
    number,
    title: str(item.title),
    question: q ? str(q.gist) || str(q.text) || null : null,
    decisions: q ? decisionsOf(q) : [],
    chat: chat && str(chat.id) ? { id: str(chat.id), title: str(chat.title), kind: str(chat.kind) } : null,
    updatedAt: num(item.lastActivityAt),
    createdAt: num(item.createdAt)
  }
}

async function botItems(run: OrcaRunner, bot: string): Promise<OwnerAction[]> {
  const actions: OwnerAction[] = []
  let cursor = ''
  // Pages of 100; a bot rarely has more than one page of needs-you items.
  for (let page = 0; page < 10; page++) {
    const args = ['bot', 'item', 'list', '--bot', bot, '--status', 'needs_you', '--limit', '100', '--json']
    if (cursor) args.push('--cursor', cursor)
    const r = result(await run(args))
    const items = Array.isArray(r.items) ? r.items : []
    actions.push(...items.map((i) => toAction(bot, i)))
    cursor = str(r.nextCursor) || str(r.cursor)
    if (!cursor) break
  }
  return actions
}

export async function collectActions(run: OrcaRunner, now = Date.now()): Promise<ActionsAnswer> {
  const listed = result(await run(['bot', 'list', '--json']))
  const bots = (Array.isArray(listed.bots) ? listed.bots : []).map((b) => str(obj(b).name)).filter(Boolean)
  const failures: ActionsAnswer['failures'] = []
  const perBot = await Promise.all(
    bots.map((bot) =>
      botItems(run, bot).catch((error: unknown) => {
        failures.push({ bot, message: error instanceof Error ? error.message : String(error) })
        return [] as OwnerAction[]
      })
    )
  )
  return { actions: perBot.flat(), bots, failures, fetchedAt: now }
}

export async function openChat(
  run: OrcaRunner,
  bot: string,
  chatId: string
): Promise<{ opened: boolean; message?: string }> {
  try {
    result(await run(['bot', 'chats', 'open', chatId, '--bot', bot, '--focus', '--json']))
    return { opened: true }
  } catch (error) {
    return { opened: false, message: error instanceof Error ? error.message : String(error) }
  }
}

/** What the status bar item shows. */
export type StatusView = { text: string; tone: 'neutral' | 'warning'; tooltip: string }

/** The status bar's words for a fresh answer, or for a read that failed outright. Plain text:
 *  a count when something waits, a quiet 0 when nothing does. */
export function statusFor(answer: ActionsAnswer | null, error?: string): StatusView {
  if (!answer) return { text: 'あなた待ち ?', tone: 'neutral', tooltip: `読み込めませんでした：${error ?? ''}` }
  const total = answer.actions.length
  const missed = answer.failures.length ? `\n読めなかった Bot：${answer.failures.map((f) => f.bot).join('、')}` : ''
  return {
    text: `あなた待ち ${total}`,
    tone: total > 0 ? 'warning' : 'neutral',
    tooltip: `${answer.bots.length} 体の Bot で ${total} 件。押すと一覧を開く${missed}`
  }
}
