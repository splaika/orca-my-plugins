// What counts as an open task and which group it belongs to, by the board's v2 rules
// (sanbo-board-v2.md): a task's state is its tasks/<id>.status and nothing else. The day starts
// at midnight, and a project the board marks inactive is not counted.
import type { Goal, Reply, Snapshot, Status, Task } from './protocol'

type Json = Record<string, unknown>
/** Collection name -> documents by id. */
export type Documents = Record<string, Record<string, Json>>

const DAY_MS = 24 * 60 * 60 * 1000
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']
const STATUSES: readonly Status[] = ['todo', 'doing', 'waiting', 'snoozed', 'done']

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const day = (v: unknown): string | null => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : null)
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {})
const pad = (n: number): string => String(n).padStart(2, '0')

/** The board's today, in this PC's time zone. */
export function boardToday(now: number): string {
  const d = new Date(now)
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

function toStatus(v: unknown): Status {
  return STATUSES.find((s) => s === v) ?? 'todo'
}

/** What the mail watcher wrote in tasks/<id>.wait, or null when nothing came back to show. */
function toReply(wait: Json): Reply | null {
  const kind = str(wait.kind)
  const checked = Date.parse(str(wait.checkedAt))
  const reply: Reply = {
    kind: kind === 'answer' || kind === 'checking' || kind === 'question' ? kind : 'none',
    who: str(wait.who),
    summary: str(wait.summary),
    checkedAt: Number.isNaN(checked) ? null : checked
  }
  return reply.summary || reply.checkedAt !== null ? reply : null
}

/** The day a task's group is decided by: the snooze's end, the next check, or the due date. */
function effectiveDay(status: Status, d: Json): string | null {
  if (status === 'snoozed') return day(d.snoozeUntil)
  if (status === 'waiting') return day(obj(d.wait).nextCheck)
  return day(d.due)
}

const isOpen = (d: Json): boolean => toStatus(d.status) !== 'done' && d.archived !== true && d.dropped !== true

/** `projectNames` fills in names the board's projects collection does not have. */
export function toSnapshot(docs: Documents, readAt: number, projectNames: Record<string, string> = {}): Snapshot {
  const { tasks = {}, projects = {}, goals = {}, inbox = {} } = docs
  const inactive = (p: string): boolean => projects[p]?.active === false
  const nameOf = (p: string): string | null => str(projects[p]?.name) || projectNames[p] || null

  let hidden = 0
  const open: Task[] = []
  for (const [id, d] of Object.entries(tasks)) {
    if (!isOpen(d)) continue
    const project = str(d.project)
    if (inactive(project)) {
      hidden++
      continue
    }
    const status = toStatus(d.status)
    open.push({
      id,
      title: str(d.title) || '（題名なし）',
      status,
      due: effectiveDay(status, d),
      why: str(d.reason),
      project: nameOf(project),
      reply: toReply(obj(d.wait))
    })
  }

  const openGoals: Goal[] = []
  for (const [id, d] of Object.entries(goals)) {
    const due = day(d.due)
    if (!due || !isOpen(d) || inactive(str(d.project))) continue
    openGoals.push({ id, title: str(d.title) || '（題名なし）', due })
  }
  const undecided = Object.values(inbox).filter((d) => d.status === 'new').length
  return { readAt, tasks: open, goals: openGoals, hidden, undecided }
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
  const view: BoardView = { today, overdue: [], dueToday: [], week: [], later: [], snoozed: 0, goals: [] }
  for (const task of snapshot.tasks.slice().sort(byDue)) {
    if (!task.due) {
      // A snooze without an end day has nothing to come back on.
      if (task.status === 'snoozed') view.snoozed++
      else view.later.push(task)
      continue
    }
    const left = daysBetween(today, task.due)
    if (task.status === 'snoozed' && left > 0) view.snoozed++
    // A wait is never overdue: a past next check means it is to be looked at today.
    else if (left < 0) (task.status === 'waiting' ? view.dueToday : view.overdue).push(task)
    else if (left === 0) view.dueToday.push(task)
    else if (left <= daysToSunday) view.week.push(task)
    else view.later.push(task)
  }
  view.goals = snapshot.goals.slice().sort(byDue)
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
