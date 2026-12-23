import { assert, test } from 'orca/testing'
import { boardToday, distance, groupByDue, shortDate, toSnapshot, type Documents } from './model'

// Wednesday 2026-12-16, 10:00 here.
const NOW = new Date(2026, 11, 16, 10).getTime()
const task = (due: string | null, more: Record<string, unknown> = {}) => ({
  title: `task due ${due}`,
  status: 'todo',
  due,
  reason: 'because',
  project: 'other',
  ...more
})

const docs: Documents = {
  tasks: {
    late: task('2026-12-10'),
    doing: task('2026-12-16', { status: 'doing' }),
    done: task('2026-12-10', { status: 'done', archived: true, doneAt: '2026-12-15T10:00:00+09:00' }),
    archived: task('2026-12-10', { archived: true }),
    sunday: task('2026-12-20'),
    monday: task('2026-12-21'),
    undated: task(null),
    // Snoozed: grouped by snoozeUntil, hidden until then.
    asleep: task('2026-12-01', { status: 'snoozed', snoozeUntil: '2026-12-17' }),
    back: task('2026-12-30', { status: 'snoozed', snoozeUntil: '2026-12-15' }),
    backToday: task('2026-12-30', { status: 'snoozed', snoozeUntil: '2026-12-16' }),
    // Waiting: grouped by wait.nextCheck, and never overdue.
    waitPast: task('2026-12-01', { status: 'waiting', wait: { who: 'A', sentAt: '2026-12-10T09:00:00+09:00', nextCheck: '2026-12-14' } }),
    waitLater: task('2026-12-01', { status: 'waiting', wait: { who: 'A', sentAt: '2026-12-10T09:00:00+09:00', nextCheck: '2026-12-18' } }),
    // The title says it waits, but only status decides: todo, overdue, no reply badge.
    flagged: task('2026-12-15', { title: '見積もりの返事待ち', flag: '返事待ち？' }),
    answered: task('2026-12-16', {
      project: 'shop',
      wait: { who: 'B', kind: 'answer', summary: 'yes', checkedAt: '2026-12-16T09:00:00+09:00' }
    }),
    shelved: task('2026-12-16', { project: 'paused' })
  },
  projects: { shop: { name: 'The shop', active: true }, paused: { name: 'Paused', active: false } },
  goals: {
    g1: { title: 'open', status: 'doing', due: '2026-12-31', project: 'shop' },
    g2: { title: 'done', status: 'done', due: '2026-12-31', archived: true },
    g3: { title: 'no date', status: 'todo', due: null },
    g4: { title: 'dropped', status: 'todo', due: '2026-12-31', archived: true, dropped: true },
    g5: { title: 'paused', status: 'todo', due: '2026-12-31', project: 'paused' }
  },
  inbox: { f1: { status: 'new' }, f2: { status: 'adopted' }, f3: { status: 'new' }, f4: { status: 'dismissed' } }
}

const ids = (tasks: { id: string }[]) => tasks.map((t) => t.id)

test('groups open tasks by the day status points to', () => {
  const snapshot = toSnapshot(docs, NOW)
  const view = groupByDue(snapshot, NOW)
  assert.deepEqual(ids(view.overdue).sort(), ['back', 'flagged', 'late'])
  assert.deepEqual(ids(view.dueToday).sort(), ['answered', 'backToday', 'doing', 'waitPast'])
  assert.deepEqual(ids(view.week).sort(), ['sunday', 'waitLater'])
  assert.deepEqual(ids(view.later), ['monday', 'undated'])
  assert.equal(view.snoozed, 1)
  assert.equal(snapshot.hidden, 1)
  assert.equal(snapshot.undecided, 2)
  assert.deepEqual(ids(view.goals), ['g1'])
})

test('takes the reply from wait and names projects from the data, then the local list', () => {
  const { tasks } = toSnapshot(docs, NOW, { other: 'Local name' })
  const byId = Object.fromEntries(tasks.map((t) => [t.id, t]))
  assert.deepEqual(byId.answered?.reply, { kind: 'answer', who: 'B', summary: 'yes', checkedAt: Date.parse('2026-12-16T00:00:00Z') })
  assert.equal(byId.waitPast?.reply, null)
  assert.equal(byId.waitPast?.status, 'waiting')
  assert.equal(byId.flagged?.status, 'todo')
  assert.equal(byId.answered?.project, 'The shop')
  assert.equal(byId.late?.project, 'Local name')
  assert.equal(byId.late?.why, 'because')
})

test('the board’s day starts at midnight, and Sunday closes the week', () => {
  assert.equal(boardToday(new Date(2026, 11, 15, 23, 59).getTime()), '2026-12-15')
  assert.equal(boardToday(new Date(2026, 11, 16, 0).getTime()), '2026-12-16')
  // On Sunday, Monday is next week.
  const sunday = groupByDue(toSnapshot(docs, NOW), new Date(2026, 11, 20, 10).getTime())
  assert.deepEqual([ids(sunday.week), ids(sunday.later)], [[], ['monday', 'undated']])
})

test('says how far off a day is', () => {
  const of = (due: string) => distance(due, '2026-12-31')
  assert.deepEqual(['2026-12-29', '2026-12-31', '2027-01-01', '2027-01-05'].map(of), ['2日超過', '今日', '明日', 'あと5日'])
  assert.equal(shortDate('2026-12-16'), '12/16（水）')
})
