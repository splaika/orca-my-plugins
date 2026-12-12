import { test, assert } from 'orca/testing'
import { applyTitles, asKeys, asTitles, cleanTitle, setHidden, setTitle, MAX_HIDDEN } from './marks.ts'
import { deletableFile } from './trash.ts'
import type { Item } from './types.ts'

const it = (key: string, title: string): Item => ({
  key, kind: 'claude', url: 'https://claude.ai/artifact/x', title, firstSeenAt: 1, updatedAt: 1, publishCount: 1, versions: [], sessionIds: [], lastCwd: ''
})

test('asKeys / asTitles drop anything that is not the expected shape', () => {
  assert.deepEqual(asKeys(['a', 3, '', null, 'b']), ['a', 'b'])
  assert.deepEqual(asKeys('a'), [])
  assert.deepEqual(asTitles({ a: ' x ', b: 3, c: '   ' }), { a: 'x' })
  assert.deepEqual(asTitles(['x']), {})
})

test('cleanTitle makes one trimmed line', () => {
  assert.equal(cleanTitle('  a\tb\n\nc  '), 'a b c')
  assert.equal(cleanTitle(null), '')
  assert.equal(cleanTitle('x'.repeat(300)).length, 200)
})

test('setHidden adds once, removes, and caps', () => {
  assert.deepEqual(setHidden(['a'], 'a', true), ['a'])
  assert.deepEqual(setHidden(['a', 'b'], 'a', false), ['b'])
  const many = Array.from({ length: MAX_HIDDEN }, (_, i) => `k${i}`)
  const next = setHidden(many, 'new', true)
  assert.equal(next.length, MAX_HIDDEN)
  assert.equal(next[next.length - 1], 'new')
})

test('setTitle sets, resets on empty or original; applyTitles keeps the original', () => {
  assert.deepEqual(setTitle({}, 'a', 'New', 'Old'), { a: 'New' })
  assert.deepEqual(setTitle({ a: 'New' }, 'a', '', 'Old'), {})
  assert.deepEqual(setTitle({ a: 'New' }, 'a', 'Old', 'Old'), {})
  const out = applyTitles([it('a', 'Old'), it('b', 'B')], { a: 'New' })
  assert.equal(out[0].title, 'New')
  assert.equal(out[0].originalTitle, 'Old')
  assert.equal(out[1].originalTitle, undefined)
})

test('deletableFile: only <scratch>/<chatId>/<name>.html that matches the key', () => {
  const v = (key: string, filePath: string): Item => ({ ...it(key, 't'), kind: 'visual', filePath })
  const dir = 'C:\\Users\\u\\AppData\\Roaming\\orca\\chat-scratch'
  assert.deepEqual(deletableFile(v('visual:abcdef12/a.html', `${dir}\\abcdef12\\a.html`), dir, 'win32'), { file: `${dir}\\abcdef12\\a.html` })
  // the folder matches without regard to case on Windows
  assert.ok('file' in deletableFile(v('visual:abcdef12/a.html', `${dir.toLowerCase()}\\abcdef12\\a.html`), dir, 'win32'))
  assert.ok('reason' in deletableFile(v('visual:abcdef12/a.html', 'C:\\other\\abcdef12\\a.html'), dir, 'win32'))
  assert.ok('reason' in deletableFile(v('visual:abcdef12/a.html', `${dir}\\abcdef12\\..\\..\\a.html`), dir, 'win32'))
  assert.ok('reason' in deletableFile(v('visual:abcdef12/a.txt', `${dir}\\abcdef12\\a.txt`), dir, 'win32'))
  assert.ok('reason' in deletableFile(v('visual:notachat/a.html', `${dir}\\notachat\\a.html`), dir, 'win32'))
  assert.ok('reason' in deletableFile(v('visual:abcdef12/b.html', `${dir}\\abcdef12\\a.html`), dir, 'win32'))
  assert.ok('reason' in deletableFile(it('claude:x', 't'), dir, 'win32'))
})

test('cleanOpenUrl / setOpenUrl / applyOpenUrls', async () => {
  const { cleanOpenUrl, setOpenUrl, applyOpenUrls, asOpenUrls } = await import('./marks.ts')
  assert.equal(cleanOpenUrl(' https://a.workers.dev '), 'https://a.workers.dev/')
  assert.equal(cleanOpenUrl('http://localhost:8787/x?y=1'), 'http://localhost:8787/x?y=1')
  for (const bad of ['', 'javascript:alert(1)', 'file:///C:/a.html', 'https://u:p@a.dev/', 'https://a dev/', 'a.workers.dev', 'data:text/html,x']) {
    assert.equal(cleanOpenUrl(bad), '', bad)
  }
  assert.deepEqual(asOpenUrls({ a: 'https://x.dev', b: 'javascript:x', c: 3 }), { a: 'https://x.dev/' })
  assert.deepEqual(setOpenUrl({}, 'a', 'https://x.dev', 'https://claude.ai/artifact/a'), { a: 'https://x.dev/' })
  assert.deepEqual(setOpenUrl({ a: 'https://x.dev/' }, 'a', '', 'o'), {})
  assert.deepEqual(setOpenUrl({ a: 'https://x.dev/' }, 'a', 'https://claude.ai/artifact/a', 'https://claude.ai/artifact/a'), {})
  const out = applyOpenUrls([it('a', 'A'), it('b', 'B')], { a: 'https://x.dev/' })
  assert.equal(out[0].openUrl, 'https://x.dev/')
  assert.equal(out[0].url, 'https://claude.ai/artifact/x')
  assert.equal(out[1].openUrl, undefined)
})
