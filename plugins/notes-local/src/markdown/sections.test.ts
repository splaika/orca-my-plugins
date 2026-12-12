import { assert, test } from 'orca/testing'
import { folderCrumbs, sectionColor, sectionIndexes, splitTitle } from './sections'
import { noteSegments } from './segments'

test('numbers the sections, each subsection with its own', () => {
  const segments = noteSegments('# Title\nIntro\n## One\n### One.a\nText\n## Two\n## Three')
  const headings = segments
    .map((segment, index) => ({ segment, section: sectionIndexes(segments)[index] }))
    .filter(({ segment }) => segment.kind === 'heading')
    .map(({ segment, section }) => `${segment.kind === 'heading' ? segment.text : ''}:${section}`)
  assert.deepEqual(headings, ['Title:0', 'One:0', 'One.a:0', 'Two:1', 'Three:2'])
})

test('gives every section a color of its own, however many there are', () => {
  for (const scheme of ['light', 'dark'] as const) {
    const colors = Array.from({ length: 60 }, (_unused, index) => sectionColor(index, scheme))
    assert.ok(colors.every((color) => /^#[0-9a-f]{6}$/.test(color)), colors.join(' '))
    assert.equal(new Set(colors).size, colors.length)
  }
  assert.notEqual(sectionColor(0, 'light'), sectionColor(0, 'dark'))
})

test('lists the folders a note sits in, outermost first', () => {
  assert.deepEqual(folderCrumbs('Work/Docs/TODO.md'), [
    { label: 'Work', path: 'Work' },
    { label: 'Docs', path: 'Work/Docs' }
  ])
  assert.deepEqual(folderCrumbs('Top.md'), [])
})

test('takes the opening # heading as the title, or the file name', () => {
  const segments = noteSegments('# Mi lista\n\nText')
  assert.deepEqual(splitTitle(segments, 'TODO'), { title: 'Mi lista', body: [{ kind: 'markdown', text: '\nText' }] })
  assert.equal(splitTitle(noteSegments('Text\n# Later'), 'TODO').title, 'TODO')
})
