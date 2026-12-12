import { assert, test } from 'orca/testing'
import { frontMatterProperties, noteTags, splitTags, stripFrontMatter } from './front-matter'

test('drops the YAML front matter and keeps the body', () => {
  assert.equal(stripFrontMatter('---\ntags:\n  - todo\n---\n# TODO\n'), '# TODO\n')
  assert.equal(stripFrontMatter('# No front matter\n---\n'), '# No front matter\n---\n')
})

test('reads the front matter as properties', () => {
  const text = '---\ntags:\n  - todo\n  - "work"\nstatus: open\naliases: [One, Two]\nempty:\nup: "[[Index|Home]]"\nnested:\n  key: value\n---\nBody'
  assert.deepEqual(frontMatterProperties(text), [
    { label: 'tags', value: 'todo, work', values: ['todo', 'work'] },
    { label: 'status', value: 'open', values: ['open'] },
    { label: 'aliases', value: 'One, Two', values: ['One', 'Two'] },
    { label: 'up', value: 'Home', values: ['Home'] }
  ])
  assert.deepEqual(frontMatterProperties('No front matter'), [])
})

test('splits the tags from the other properties', () => {
  const properties = frontMatterProperties('---\ntags: [a, "#b"]\ntag: c d\nestado: x\n---\n')
  assert.deepEqual(splitTags(properties), { tags: ['a', 'b', 'c', 'd'], others: [{ label: 'estado', value: 'x', values: ['x'] }] })
})

test('tells a property that links to files from one that names them', () => {
  const properties = frontMatterProperties('---\nattachments:\n  - "[[Docs/plan.docx|The plan]]"\n  - "[[sheet.xlsx]]"\none: "[[plan.docx]]"\nnote: "[[Release]]"\nmixed: ["[[a.pdf]]", text]\nname: plan.docx\n---\n')
  assert.deepEqual(properties.map((property) => [property.label, property.value, property.files]), [
    ['attachments', 'The plan, sheet.xlsx', [{ label: 'The plan', target: 'Docs/plan.docx' }, { label: 'sheet.xlsx', target: 'sheet.xlsx' }]],
    ['one', 'plan.docx', [{ label: 'plan.docx', target: 'plan.docx' }]],
    ['note', 'Release', undefined],
    ['mixed', 'a.pdf, text', undefined],
    ['name', 'plan.docx', undefined]
  ])
})

test('reads the tags of a note from its property, not the #words of its text', () => {
  const text = '---\ntags: [Task, "#work/guess", task]\n---\nDo it #Today, see [[Note#part]] and https://x.y/#n.'
  assert.deepEqual(noteTags(text), ['task', 'work/guess'])
})
