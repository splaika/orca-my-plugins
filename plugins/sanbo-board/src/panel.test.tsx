import { assert, mockHost, mount, test } from 'orca/testing'
import { SAMPLE_URL, sampleAnswer, sampleSnapshot } from './fixtures'
import * as panel from './panel'
import type { BoardAnswer } from './protocol'

const HOUR_MS = 60 * 60 * 1000

async function open(saved: BoardAnswer, fresh = saved) {
  const host = mockHost({
    requests: { 'board.get': () => saved, 'board.refresh': () => fresh },
    results: { 'shell.openExternal': { opened: true } }
  })
  const view = await mount(panel, { host })
  const asked = () => host.callsOf('plugin.request').map((p) => (p as { name: string }).name)
  return { host, view, asked, text: () => JSON.stringify(view.tree()) }
}

test('shows counts and groups, and a press opens the reason', async () => {
  const { view, asked, text } = await open(sampleAnswer())
  const groups = view.findAll({ type: 'Heading' }).map((h) => h.text)
  assert.ok(groups.includes('期限切れ（2）') && groups.includes('今日（2）'))
  assert.ok(text().includes('6日超過') && text().includes('返事あり：確認中') && text().includes('先送り中 1 件') && text().includes('判断待ちの取り込み 2 件'))
  // Read three minutes ago: no new read.
  assert.deepEqual(asked(), ['board.get'])

  assert.ok(!text().includes('金額の確認に時間がかかっている'))
  const row = () => view.findAll({ type: 'ListItem' })[0]!
  await view.press(row())
  assert.ok(text().includes('金額の確認に時間がかかっている') && text().includes('返事（みどり商事 青山さん）'))
  await view.press(row())
  assert.ok(!text().includes('金額の確認に時間がかかっている'))
  assert.deepEqual([view.errors, view.warnings], [[], []])
  await view.unmount()
})

test('opens the board', async () => {
  const { host, view } = await open(sampleAnswer())
  await view.press({ type: 'Button', text: 'ボードを開く' })
  assert.deepEqual(host.callsOf('shell.openExternal'), [{ url: SAMPLE_URL }])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('reads again when the copy is old, and keeps showing it when that fails', async () => {
  const old = sampleAnswer({ snapshot: sampleSnapshot(Date.now() - 5 * HOUR_MS) })
  const { view, asked, text } = await open(old, { ...old, problem: { code: 'timeout', detail: '' } })
  assert.deepEqual(asked(), ['board.get', 'board.refresh'])
  assert.ok(text().includes('読み込みをやめました') && text().includes('に読んだ内容です') && text().includes('期限切れ（2）'))
  await view.unmount()
})

test('explains a missing address and an empty board', async () => {
  const unset = await open({ snapshot: null, boardUrl: null, problem: { code: 'no_url', detail: '' } })
  assert.ok(unset.text().includes('ボードの場所がまだ決まっていません'))
  await unset.view.unmount()
  const empty = await open(sampleAnswer({ snapshot: { readAt: Date.now(), tasks: [], goals: [], hidden: 0, undecided: 0 } }))
  assert.ok(empty.text().includes('残っているタスクはありません'))
  await empty.view.unmount()
})
