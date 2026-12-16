import { test, assert } from 'orca/testing'
import { MAX_OPEN_TABS, addTab, asOpenTabs, latestTab, learnLanded, newTabOf, reusableTab, stillShows, type OpenTab } from './tabs.ts'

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

test('stillShows: an artifact under its own or its redirected id; a file without case or #; other pages exactly', () => {
  const t = tab('p1')
  assert.ok(stillShows('https://claude.ai/artifact/a?x=1#top', t))
  assert.ok(stillShows('https://claude.ai/artifact/NwN1XL?sk=1', { ...t, landed: 'NwN1XL' }))
  assert.ok(!stillShows('https://claude.ai/artifact/other', { ...t, landed: 'NwN1XL' }))
  assert.ok(!stillShows('https://claude.ai/artifact/NwN1XL', t), 'an id not seen at opening may be another artifact')
  assert.ok(!stillShows('https://claude.ai/login?returnTo=%2Fartifact%2Fa', t))
  assert.ok(stillShows('file:///C:/x.html#s2', tab('p2', { url: 'file:///c:/x.html' })))
  assert.ok(!stillShows('https://a.example/#/settings', tab('p3', { url: 'https://a.example/#/report/1' })))
})

test('learnLanded keeps only the redirected id of that page', () => {
  const list = [tab('p1'), tab('p2')]
  assert.deepEqual(learnLanded(list, 'p1', 'https://claude.ai/artifact/NwN1XL?sk=secret').map((t) => t.landed), ['NwN1XL', undefined])
  assert.equal(learnLanded(list, 'p1', 'https://claude.ai/code/artifact/a'), list)
  assert.equal(learnLanded(list, 'p9', 'https://claude.ai/artifact/NwN1XL'), list)
  assert.equal(learnLanded(list, 'p1', 'https://claude.ai/login'), list)
})

test('newTabOf finds only a tab not known before, at the address or (when active) at a redirected one', () => {
  const url = 'https://claude.ai/code/artifact/a'
  const old = tab('p1')
  const at = (browserPageId: string, u: string, active = false) => ({ browserPageId, url: u, active })
  assert.equal(newTabOf(url, [at('p1', url), at('p2', url)], [old]), 'p2')
  assert.equal(newTabOf(url, [at('p1', url, true)], [old]), undefined)
  assert.equal(newTabOf(url, [at('p3', 'https://claude.ai/artifact/NwN', true)], [old]), 'p3')
  assert.equal(newTabOf(url, [at('p3', 'https://claude.ai/artifact/NwN')], [old]), undefined)
  assert.equal(newTabOf('file:///C:/x.html', [at('p3', 'https://claude.ai/artifact/NwN', true)], []), undefined)
})
