import { test, assert } from 'orca/testing'
import { MAX_OPEN_TABS, addTab, asOpenTabs, latestTab, learnLanded, reusableTab, stillShows, type OpenTab } from './tabs.ts'

const tab = (page: string, over: Partial<OpenTab> = {}): OpenTab => ({ page, target: 'C:/dev/app', url: 'https://claude.ai/code/artifact/a', at: 100, ...over })

test('asOpenTabs drops malformed rows; addTab replaces the same page and caps the list', () => {
  assert.deepEqual(asOpenTabs('x'), [])
  assert.deepEqual(asOpenTabs([tab('p1'), null, { page: 'p 2' }, { ...tab('p3'), at: 'now' }]), [tab('p1')])
  let list: OpenTab[] = []
  for (let i = 0; i < MAX_OPEN_TABS + 5; i++) list = addTab(list, tab(`p${i}`))
  assert.equal(list.length, MAX_OPEN_TABS)
  assert.equal(list[0].page, 'p5')
  assert.deepEqual(addTab([tab('p1'), tab('p2')], tab('p1', { at: 200 })).map((t) => t.page), ['p2', 'p1'])
})

test('latestTab and reusableTab look only in the same workspace folder, whatever its slashes', () => {
  const list = [tab('p1'), tab('p2', { target: 'D:/other' }), tab('p3', { url: 'file:///C:/x.html' })]
  assert.equal(latestTab(list, 'c:\\dev\\app\\')?.page, 'p3')
  assert.equal(reusableTab(list, 'C:\\dev\\app', 'https://claude.ai/code/artifact/a', 100)?.page, 'p1')
  assert.equal(reusableTab(list, 'C:/dev/app', 'https://claude.ai/code/artifact/a', 101), undefined, 'changed after the tab was opened')
  assert.equal(reusableTab(list, 'E:/none', 'https://claude.ai/code/artifact/a', 0), undefined)
})

test('stillShows: the same artifact under the address claude.ai sends it on to; other pages must match exactly', () => {
  const t = tab('p1')
  assert.ok(stillShows('https://claude.ai/artifact/a?x=1#top', t))
  assert.ok(stillShows('https://claude.ai/artifact/NwN1XL?sk=1', t), 'sent on, id not seen before')
  assert.ok(stillShows('https://claude.ai/artifact/NwN1XL', { ...t, landed: 'NwN1XL' }))
  assert.ok(!stillShows('https://claude.ai/artifact/other', { ...t, landed: 'NwN1XL' }))
  assert.ok(!stillShows('https://claude.ai/login?returnTo=%2Fartifact%2Fa', t))
  assert.ok(stillShows('file:///C:/x.html#s2', tab('p2', { url: 'file:///c:/x.html' })))
  assert.ok(!stillShows('https://a.example/other', tab('p3', { url: 'https://a.example/' })))
})

test('learnLanded keeps only the id, once, and only for a tab that is still on an artifact', () => {
  const list = [tab('p1'), tab('p2'), tab('p3', { url: 'file:///C:/x.html' })]
  const next = learnLanded(list, [
    { browserPageId: 'p1', url: 'https://claude.ai/artifact/NwN1XL?sk=secret' },
    { browserPageId: 'p2', url: 'https://claude.ai/code/artifact/a' },
    { browserPageId: 'p3', url: 'https://claude.ai/artifact/zzz' }
  ])
  assert.deepEqual(next.map((t) => t.landed), ['NwN1XL', undefined, undefined])
  assert.equal(learnLanded(next, [{ browserPageId: 'p1', url: 'https://claude.ai/artifact/other' }]), next)
})
