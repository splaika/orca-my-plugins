import { assert, test } from 'orca/testing'
import { boardToday, distance, groupByDue, shortDate, toSnapshot, type Documents } from './model'

// Wednesday 2026-12-16, 10:00 here.
const NOW = new Date(2026, 11, 16, 10).getTime()
const act = (due: string, more: Record<string, unknown> = {}) => ({ t: `task due ${due}`, due, why: 'because', p: 'other', ...more })

const docs: Documents = {
  acts: {
    late: act('2026-12-10'),
    done: act('2026-12-10'),
    undone: act('2026-12-16'),
    sunday: act('2026-12-20'),
    monday: act('2026-12-21'),
    asleep: act('2026-12-01'),
    back: act('2026-12-14'),
    backEarly: act('2026-12-30'),
    hidden: act('2026-12-16', { p: 'shelved' }),
    moved: act('2026-12-16', { p: 'shelved' })
  },
  actions: { done: { done: true }, undone: { done: false } },
  taskmeta: {
    asleep: { snooze: '2026-12-17' },
    back: { snooze: '2026-12-15' },
    backEarly: { snooze: '2026-12-16' },
    moved: { p: 'shop' }
  },
  loose: { n1: { kind: 'today', due: '2026-12-16', t: 'note', memo: 'why not' }, n2: { kind: 'someday', t: 'one day' } },
  goals: {
    g1: { title: 'open', status: 'doing', due: '2026-12-31' },
    g2: { title: 'done', status: 'done', due: '2026-12-31' },
    g3: { title: 'no date', status: 'todo', due: '' }
  },
  replies: { late: { kind: 'answer', who: 'A', next: { who: 'B', what: 'call' }, checkedAt: '2026-12-16T09:00:00+09:00' } },
  projmeta: { shelved: { ex: true } },
  customproj: { shop: { name: 'The shop' } }
}

const ids = (tasks: { id: string }[]) => tasks.map((t) => t.id)

test('groups open tasks by due date with the board’s own rules', () => {
  const snapshot = toSnapshot(docs, NOW)
  const view = groupByDue(snapshot, NOW)
  assert.deepEqual(ids(view.overdue), ['late', 'back'])
  assert.deepEqual(ids(view.dueToday).sort(), ['L_n1', 'backEarly', 'moved', 'undone'])
  assert.deepEqual(ids(view.week), ['sunday'])
  assert.deepEqual(ids(view.later), ['monday'])
  assert.equal(view.snoozed, 1)
  assert.equal(snapshot.hidden, 1)
  assert.deepEqual(ids(view.goals), ['g1'])
})

test('keeps the reply and names projects from the data, then the local list', () => {
  const { tasks } = toSnapshot(docs, NOW, { other: 'Local name' })
  const byId = Object.fromEntries(tasks.map((t) => [t.id, t]))
  assert.equal(byId.late?.reply?.next, 'B：call')
  assert.equal(byId.late?.reply?.checkedAt, Date.parse('2026-12-16T00:00:00Z'))
  assert.equal(byId.moved?.project, 'The shop')
  assert.equal(byId.late?.project, 'Local name')
})

test('the board’s day starts at 4:00, and Sunday closes the week', () => {
  assert.equal(boardToday(new Date(2026, 11, 16, 3, 59).getTime()), '2026-12-15')
  assert.equal(boardToday(new Date(2026, 11, 16, 4).getTime()), '2026-12-16')
  // On Sunday, Monday is next week.
  const sunday = groupByDue(toSnapshot(docs, NOW), new Date(2026, 11, 20, 10).getTime())
  assert.deepEqual([ids(sunday.week), ids(sunday.later)], [[], ['monday', 'backEarly']])
})

test('says how far off a day is', () => {
  const of = (due: string) => distance(due, '2026-12-31')
  assert.deepEqual(['2026-12-29', '2026-12-31', '2027-01-01', '2027-01-05'].map(of), ['2日超過', '今日', '明日', 'あと5日'])
  assert.equal(shortDate('2026-12-16'), '12/16（水）')
})
