// What counts as an open task and which group it belongs to. The rules are the board's own:
// its day starts at 4:00, a put-off task is hidden until its day, and a project the board marks
// as excluded is not counted.
import type { Goal, Reply, Snapshot, Task } from './protocol'

type Json = Record<string, unknown>
/** Collection name -> documents by id. */
export type Documents = Record<string, Record<string, Json>>

const DAY_MS = 24 * 60 * 60 * 1000
const DAY_START_MS = 4 * 60 * 60 * 1000
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']
const WAITING = /(返事|返信|回答|確認|連絡)(を)?待ち|待っている|待ってい|催促|確認中/

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const day = (v: unknown): string | null => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : null)
const pad = (n: number): string => String(n).padStart(2, '0')

/** The board's today, in this PC's time zone. */
export function boardToday(now: number): string {
  const d = new Date(now - DAY_START_MS)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function dayNumber(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number)
  return Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1) / DAY_MS
}

export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from)
}

/** 0 is Sunday. 1970-01-01 was a Thursday. */
function weekday(ymd: string): number {
  return (((dayNumber(ymd) + 4) % 7) + 7) % 7
}

export function shortDate(ymd: string): string {
  const [, m, d] = ymd.split('-').map(Number)
  return `${m}/${d}（${WEEKDAYS[weekday(ymd)]}）`
}

function toReply(doc: Json | undefined): Reply | null {
  if (!doc) return null
  const kind = str(doc.kind)
  const next = (doc.next && typeof doc.next === 'object' ? doc.next : {}) as Json
  const checked = Date.parse(str(doc.checkedAt))
  return {
    kind: kind === 'answer' || kind === 'checking' || kind === 'question' ? kind : 'none',
    who: str(doc.who),
    summary: str(doc.summary),
    next: [str(next.who), str(next.what)].filter(Boolean).join('：'),
    checkedAt: Number.isNaN(checked) ? null : checked
  }
}

/** `projectNames` fills in names the board keeps in its page rather than in its data. */
export function toSnapshot(docs: Documents, readAt: number, projectNames: Record<string, string> = {}): Snapshot {
  const { acts = {}, actions = {}, taskmeta = {}, loose = {}, goals = {}, replies = {}, projmeta = {}, customproj = {} } = docs

  // A one-off note is a task only when it has a day; its id gets the board's L_ prefix.
  const notes = Object.entries(loose)
    .filter(([, d]) => d.kind === 'today' || d.kind === 'dated')
    .map(([id, d]): [string, Json] => [`L_${id}`, { ...d, why: d.memo }])

  let hidden = 0
  const tasks: Task[] = []
  for (const [id, d] of [...Object.entries(acts), ...notes]) {
    if (actions[id]?.done === true) continue
    const project = str(taskmeta[id]?.p) || str(d.p)
    if (projmeta[project]?.ex === true) {
      hidden++
      continue
    }
    const title = str(d.t)
    const why = str(d.why)
    tasks.push({
      id,
      title: title || '（題名なし）',
      due: day(d.due),
      why,
      project: str(customproj[project]?.name) || projectNames[project] || null,
      snooze: day(taskmeta[id]?.snooze),
      reply: toReply(replies[id]),
      waiting: WAITING.test(`${title} ${why}`)
    })
  }

  const openGoals: Goal[] = []
  for (const [id, d] of Object.entries(goals)) {
    const due = day(d.due)
    if (d.status === 'done' || !due) continue
    openGoals.push({ id, title: str(d.title) || '（題名なし）', due, snooze: day(taskmeta[id]?.snooze) })
  }
  return { readAt, tasks, goals: openGoals, hidden }
}

export type BoardView = {
  today: string
  overdue: Task[]
  dueToday: Task[]
  /** Tomorrow through Sunday. */
  week: Task[]
  later: Task[]
  snoozed: number
  goals: Goal[]
}

const byDue = (a: { due: string | null }, b: { due: string | null }): number =>
  (a.due ?? '9').localeCompare(b.due ?? '9')

export function groupByDue(snapshot: Snapshot, now: number): BoardView {
  const today = boardToday(now)
  const daysToSunday = (7 - weekday(today)) % 7
  const asleep = (x: { snooze: string | null }): boolean => x.snooze !== null && x.snooze > today
  const view: BoardView = { today, overdue: [], dueToday: [], week: [], later: [], snoozed: 0, goals: [] }
  for (const task of snapshot.tasks.slice().sort(byDue)) {
    if (asleep(task)) {
      view.snoozed++
      continue
    }
    if (!task.due) {
      view.later.push(task)
      continue
    }
    const left = daysBetween(today, task.due)
    if (left < 0) view.overdue.push(task)
    // Put off until today: it comes back today, even when it is due later.
    else if (left === 0 || task.snooze === today) view.dueToday.push(task)
    else if (left <= daysToSunday) view.week.push(task)
    else view.later.push(task)
  }
  view.goals = snapshot.goals.filter((g) => !asleep(g)).sort(byDue)
  return view
}

/** How far off a day is, in words. */
export function distance(due: string, today: string): string {
  const left = daysBetween(today, due)
  if (left < 0) return `${-left}日超過`
  if (left === 0) return '今日'
  if (left === 1) return '明日'
  return `あと${left}日`
}
