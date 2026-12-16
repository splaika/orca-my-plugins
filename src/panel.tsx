// The board at a glance in Orca's right sidebar: counts, then open tasks by due date. Read only.
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Collapsible,
  EmptyState,
  Grid,
  Heading,
  IconButton,
  List,
  ListItem,
  plugin,
  read,
  RelativeTime,
  Row,
  set,
  shell,
  Skeleton,
  Spinner,
  Stack,
  Text,
  update,
  type PanelContext,
  type Tone
} from 'orca'
import { boardToday, distance, groupByDue, shortDate } from './model'
import type { BoardAnswer, Goal, Task } from './protocol'
import { PROBLEMS, replyLabel } from './words'

/** A copy older than this is read again while the panel is on screen. */
const REFRESH_MS = 15 * 60 * 1000
/** Older than this, the panel says so in a box. */
const OLD_MS = 3 * 60 * 60 * 1000
const TICK_MS = 60 * 1000

const answer = atom<BoardAnswer | null>(null)
const loading = atom(false)
const openTask = atom<string | null>(null)
/** Moves the groups on at the board's day change without reading again. */
const now = atom(Date.now())
/** When the last read started, so a failing one is not retried every minute. */
let lastTry = 0

export async function refresh(): Promise<void> {
  if (read(loading)) return
  set(loading, true)
  lastTry = Date.now()
  try {
    set(answer, await plugin.request('board.refresh', undefined, { timeoutMs: 90_000 }))
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    update(answer, (a) => ({
      snapshot: a?.snapshot ?? null,
      boardUrl: a?.boardUrl ?? null,
      problem: { code: 'read_failed' as const, detail }
    }))
  } finally {
    set(now, Date.now())
    set(loading, false)
  }
}

function refreshIfOld(): void {
  const readAt = read(answer)?.snapshot?.readAt ?? 0
  if (Date.now() - Math.max(readAt, lastTry) > REFRESH_MS) void refresh()
}

export function setup(ctx: PanelContext): void {
  lastTry = 0
  set(now, Date.now())
  // The saved copy shows at once; a fresh read follows when that copy is old.
  void plugin
    .request('board.get')
    .then((a) => set(answer, a))
    .catch(() => undefined)
    .then(refreshIfOld)
  const timer = setInterval(() => {
    if (!read(ctx.visible)) return
    set(now, Date.now())
    refreshIfOld()
  }, TICK_MS)
  ctx.subscriptions.push({ dispose: () => clearInterval(timer) })
}

const clock = (at: number): string => {
  const d = new Date(at)
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

function Tile({ label, count, tone }: { label: string; count: number; tone: Tone }) {
  return (
    <Box border radius="md" padding="sm" align="center" background={count > 0 && tone !== 'neutral' ? tone : 'card'}>
      <Heading level={1}>{String(count)}</Heading>
      <Text size="sm">{label}</Text>
    </Box>
  )
}

function Detail({ task, today }: { task: Task; today: string }) {
  const { reply } = task
  return (
    <Box padding="sm" gap="sm" background="muted" radius="md">
      <Stack gap="none">
        <Text size="xs" muted>
          理由・経緯
        </Text>
        <Text size="sm">{task.why || '（書かれていません）'}</Text>
      </Stack>
      {reply && (reply.summary || reply.who) ? (
        <Stack gap="none">
          <Text size="xs" muted>
            {reply.who ? `返事（${reply.who}）` : '返事'}
          </Text>
          <Text size="sm">{reply.summary || '（中身は書かれていません）'}</Text>
        </Stack>
      ) : null}
      {reply?.next ? (
        <Stack gap="none">
          <Text size="xs" muted>
            次の一手
          </Text>
          <Text size="sm">{reply.next}</Text>
        </Stack>
      ) : null}
      {reply?.checkedAt ? (
        <Text size="xs" muted>{`返事は ${clock(reply.checkedAt)} に確認`}</Text>
      ) : null}
      {task.snooze && task.snooze <= today ? (
        <Text size="xs" muted>{`${shortDate(task.snooze)} まで先送りしていました`}</Text>
      ) : null}
    </Box>
  )
}

function TaskRow({ task, today, tone }: { task: Task; today: string; tone: Tone }) {
  const open = read(openTask) === task.id
  const reply = replyLabel(task)
  return (
    <ListItem current={open} onPress={() => set(openTask, open ? null : task.id)}>
      <Stack gap="xs">
        {/* Not the title prop: Orca cuts that to one line, and a narrow sidebar needs the wrap. */}
        <Text weight="medium">{task.title}</Text>
        <Row gap="xs" wrap>
          <Badge tone={tone}>{task.due ? distance(task.due, today) : '期限なし'}</Badge>
          {task.due ? (
            <Text size="xs" muted>
              {shortDate(task.due)}
            </Text>
          ) : null}
          {reply ? <Badge tone={reply.tone}>{reply.label}</Badge> : null}
          {task.snooze && task.snooze <= today ? <Badge>先送りから戻った</Badge> : null}
          {task.project ? (
            <Text size="xs" muted>
              {task.project}
            </Text>
          ) : null}
        </Row>
        {open ? <Detail task={task} today={today} /> : null}
      </Stack>
    </ListItem>
  )
}

function Group({ title, tasks, today, tone }: { title: string; tasks: Task[]; today: string; tone: Tone }) {
  if (tasks.length === 0) return null
  return (
    <Stack gap="xs">
      <Heading level={2}>{`${title}（${tasks.length}）`}</Heading>
      <List label={title}>
        {tasks.map((task) => (
          <TaskRow key={task.id} task={task} today={today} tone={tone} />
        ))}
      </List>
    </Stack>
  )
}

function Goals({ goals, today }: { goals: Goal[]; today: string }) {
  if (goals.length === 0) return null
  const late = goals.filter((g) => g.due < today).length
  return (
    <Collapsible
      title={`ゴール（${goals.length}）`}
      description={late ? `期限を過ぎたもの ${late} 件。上の件数には入れていません` : '上の件数には入れていません'}
    >
      <List label="ゴール">
        {goals.map((g) => (
          <ListItem key={g.id}>
            <Text size="sm">{g.title}</Text>
            <Text size="xs" muted>{`${shortDate(g.due)}・${distance(g.due, today)}`}</Text>
          </ListItem>
        ))}
      </List>
    </Collapsible>
  )
}

function Problem({ answer: a }: { answer: BoardAnswer }) {
  if (!a.problem) return null
  const words = PROBLEMS[a.problem.code]
  return (
    <Callout tone={a.snapshot ? 'warning' : 'danger'} title={words.title}>
      <Text size="sm">{words.todo}</Text>
      {a.snapshot ? (
        <Text size="sm">{`いま出ているのは、${clock(a.snapshot.readAt)} に読んだ内容です。`}</Text>
      ) : null}
    </Callout>
  )
}

function Board({ answer: a }: { answer: BoardAnswer }) {
  const { snapshot } = a
  if (!snapshot) return null
  const view = groupByDue(snapshot, read(now))
  const { today } = view
  const shown = view.overdue.length + view.dueToday.length + view.week.length + view.later.length
  const aside = [
    view.snoozed ? `先送り中 ${view.snoozed} 件` : '',
    snapshot.hidden ? `対象外の案件 ${snapshot.hidden} 件` : ''
  ].filter(Boolean)
  return (
    <Stack gap="md">
      <Grid columns={3} gap="xs">
        <Tile label="期限切れ" count={view.overdue.length} tone="danger" />
        <Tile label="今日" count={view.dueToday.length} tone="warning" />
        <Tile label="今週" count={view.week.length} tone="neutral" />
      </Grid>
      {shown === 0 ? (
        <EmptyState icon="check" title="残っているタスクはありません" description="期限切れも、これからの分もありません。" />
      ) : null}
      <Group title="期限切れ" tasks={view.overdue} today={today} tone="danger" />
      <Group title="今日" tasks={view.dueToday} today={today} tone="warning" />
      <Group title="今週" tasks={view.week} today={today} tone="neutral" />
      <Group title="来週以降" tasks={view.later} today={today} tone="neutral" />
      <Goals goals={view.goals} today={today} />
      {aside.length ? <Text size="xs" muted>{`ここに出していないもの：${aside.join('、')}`}</Text> : null}
    </Stack>
  )
}

export default function Panel() {
  const a = read(answer)
  const busy = read(loading)
  const url = a?.boardUrl ?? null
  const readAt = a?.snapshot?.readAt ?? null
  const old = readAt !== null && read(now) - readAt > OLD_MS
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Row justify="between" align="center">
          <Heading level={2}>{shortDate(boardToday(read(now)))}</Heading>
          <Row gap="xs" align="center">
            <Button
              size="sm"
              variant="outline"
              icon="open-external"
              disabled={!url}
              onPress={() => (url ? shell.openExternal(url) : undefined)}
            >
              ボードを開く
            </Button>
            <IconButton icon="refresh" label="今の内容を読み直す" size="sm" disabled={busy} onPress={refresh} />
          </Row>
        </Row>
        <Row gap="xs" align="center" wrap>
          {readAt !== null ? (
            <Text size="xs" muted>
              {clock(readAt)} 時点（<RelativeTime at={readAt} />）
            </Text>
          ) : null}
          {busy ? <Spinner label="読み込み中" /> : null}
        </Row>
      </Stack>
      {a ? <Problem answer={a} /> : null}
      {old && !a?.problem && !busy ? (
        <Callout tone="warning" title="内容が古くなっています">
          <Text size="sm">更新ボタンを押すと、今の内容を読み直します。</Text>
        </Callout>
      ) : null}
      {a?.snapshot ? <Board answer={a} /> : null}
      {!a || (!a.snapshot && busy) ? <Skeleton lines={6} label="ボードを読み込み中" /> : null}
    </Stack>
  )
}
