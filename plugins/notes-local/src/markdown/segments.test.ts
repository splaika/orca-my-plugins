import { assert, test } from 'orca/testing'
import { splitTitle } from './sections'
import { noteSegments, taskOnLine } from './segments'

test('turns an Obsidian callout into its own segment', () => {
  const segments = noteSegments('Intro\n\n> [!warning] One client\n> Only one at a time.\n> Really.\n\nAfter')
  assert.deepEqual(segments, [
    { kind: 'markdown', text: 'Intro\n' },
    { kind: 'callout', tone: 'warning', title: 'One client', text: 'Only one at a time. Really.' },
    { kind: 'markdown', text: '\nAfter' }
  ])
})

test('names an untitled callout after its type and maps unknown types to neutral', () => {
  const [callout] = noteSegments('> [!TIP]\n> Short')
  assert.deepEqual(callout, { kind: 'callout', tone: 'success', title: 'Tip', text: 'Short' })
  const [other] = noteSegments('> [!custom] Mine\n> Body')
  assert.equal(other.kind === 'callout' && other.tone, 'neutral')
})

test('makes each heading its own segment, levels past 4 drawn as 4, inline marks dropped', () => {
  const segments = noteSegments('# TODO\n\n## Tickets **en** curso\nText\n###### Deep `code`\n```\n# not a heading\n```')
  assert.deepEqual(segments, [
    { kind: 'heading', level: 1, text: 'TODO', markdown: '# TODO' },
    { kind: 'heading', level: 2, text: 'Tickets en curso', markdown: '## Tickets **en** curso' },
    { kind: 'markdown', text: 'Text' },
    { kind: 'heading', level: 4, text: 'Deep code', markdown: '#### Deep `code`' },
    { kind: 'markdown', text: '```\n# not a heading\n```' }
  ])
})

test('leaves a callout-looking line inside a code fence alone', () => {
  const segments = noteSegments('```\n> [!warning] not a callout\n```')
  assert.equal(segments.length, 1)
  assert.equal(segments[0].kind, 'markdown')
})

test('draws a paragraph that links to notes as runs, its links to press; code and web links stay', () => {
  const segments = noteSegments('[[A]] and [b](B.md) and [web](https://x.y) and `[[code]]` **bold [[C|see]]**.\n```\n[[fenced]]\n```', 'Docs/TODO.md')
  assert.deepEqual(segments, [
    {
      kind: 'rich',
      runs: [
        { kind: 'note', text: 'A', target: 'A' },
        { kind: 'text', text: ' and ' },
        { kind: 'note', text: 'b', target: 'Docs/B.md' },
        { kind: 'text', text: ' and ' },
        { kind: 'link', text: 'web', href: 'https://x.y' },
        { kind: 'text', text: ' and ' },
        { kind: 'text', text: '[[code]]', code: true },
        { kind: 'text', text: ' ' },
        { kind: 'text', text: 'bold ', bold: true },
        { kind: 'note', text: 'see', target: 'C' },
        { kind: 'text', text: '.' }
      ]
    },
    { kind: 'markdown', text: '```\n[[fenced]]\n```' }
  ])
})

test('leaves to Orca the text with no link to the vault, and draws a whole list when one item has one', () => {
  assert.deepEqual(noteSegments('Plain *text* and [web](https://x.y).\n\n- One\n- Two\n\n1. See [[A]]\n   - nested https://x.y/z.\n2. Last'), [
    { kind: 'markdown', text: 'Plain *text* and [web](https://x.y).\n\n- One\n- Two\n' },
    {
      kind: 'list',
      items: [
        { level: 0, marker: '1.', runs: [{ kind: 'text', text: 'See ' }, { kind: 'note', text: 'A', target: 'A' }] },
        { level: 1, marker: '•', runs: [{ kind: 'text', text: 'nested ' }, { kind: 'link', text: 'https://x.y/z', href: 'https://x.y/z' }, { kind: 'text', text: '.' }] },
        { level: 0, marker: '2.', runs: [{ kind: 'text', text: 'Last' }] }
      ]
    }
  ])
})

test('keeps a callout title plain text, its links included', () => {
  const [callout] = noteSegments('> [!note] See [[Other]]\n> Body')
  assert.equal(callout.kind === 'callout' && callout.title, 'See Other')
})

test('makes an image on a line of its own a segment, by name or by its path from the note', () => {
  const segments = noteSegments('Before\n![[pic.png|300]]\n![The plan](../img/plan%201.jpg)\nInline ![[pic.png]] stays\n![[Other note]]\n![web](https://x.y/a.png)', 'Docs/TODO.md')
  assert.deepEqual(segments, [
    { kind: 'markdown', text: 'Before' },
    { kind: 'image', target: 'pic.png', alt: 'pic.png', width: 300 },
    { kind: 'image', target: 'img/plan 1.jpg', alt: 'The plan' },
    { kind: 'markdown', text: 'Inline *(pic.png)* stays *(Other note)*' },
    { kind: 'badges', items: [{ alt: 'web', url: 'https://x.y/a.png' }] }
  ])
})

test('reads a README HTML block like the rest of the note, each piece lined up as the block says', () => {
  const readme = [
    '<div align="center">',
    '',
    '# <img src="assets/icon.png" alt="" width="40"> Vault',
    '',
    '**Tagline**',
    '',
    '[![Obsidian](https://img.shields.io/badge/Obsidian-7C3AED)](https://obsidian.md/)',
    '<a href="https://git-scm.com/"><img src="https://img.shields.io/badge/Git-F05032" alt="Git"></a>',
    '',
    '<img src="assets/cover.png" alt="The cover" width="820">',
    '',
    '</div>',
    '',
    '## After',
    '<p align="right"><img src="assets/cover.png" alt="Again" width="40"></p>',
    'Plain'
  ].join('\n')
  assert.deepEqual(noteSegments(readme, 'Docs/README.md'), [
    { kind: 'heading', level: 1, text: 'Vault', markdown: '# Vault', icon: 'Docs/assets/icon.png', align: 'center' },
    { kind: 'markdown', text: '\n**Tagline**\n', align: 'center' },
    {
      kind: 'badges',
      items: [
        { alt: 'Obsidian', url: 'https://img.shields.io/badge/Obsidian-7C3AED' },
        { alt: 'Git', url: 'https://img.shields.io/badge/Git-F05032' }
      ],
      align: 'center'
    },
    { kind: 'image', target: 'Docs/assets/cover.png', alt: 'The cover', width: 820, align: 'center' },
    { kind: 'heading', level: 2, text: 'After', markdown: '## After' },
    { kind: 'image', target: 'Docs/assets/cover.png', alt: 'Again', width: 40, align: 'right' },
    { kind: 'markdown', text: 'Plain' }
  ])
  assert.deepEqual(splitTitle(noteSegments(readme, 'Docs/README.md'), 'README').align, 'center')
})

test('takes a vault icon before a heading text, outside an HTML block, and drops the tag', () => {
  const segments = noteSegments('# <img src="icon.png" width="32"> Name\nText', 'README.md')
  assert.deepEqual(segments[0], { kind: 'heading', level: 1, text: 'Name', markdown: '# Name', icon: 'icon.png' })
  assert.equal(splitTitle(segments, 'README').icon, 'icon.png')
})

test('joins the lines a paragraph or list item wraps over, and leaves code and tables', () => {
  const text = 'One\ntwo.\n\n- Item\n  goes on.\n- Next\n\n```\na\nb\n```\n| a |\n| b |\nHard  \nbreak'
  assert.deepEqual(noteSegments(text), [
    { kind: 'markdown', text: 'One two.\n\n- Item goes on.\n- Next\n\n```\na\nb\n```\n| a |\n| b |\nHard  \nbreak' }
  ])
})

test('reads a task line: its level, status and text', () => {
  assert.deepEqual(taskOnLine('- [ ] Buy'), { level: 0, status: 'todo', text: 'Buy' })
  assert.deepEqual(taskOnLine('\t* [x] Done'), { level: 1, status: 'done', text: 'Done' })
  assert.deepEqual(taskOnLine('    - [-] Dropped'), { level: 2, status: 'cancelled', text: 'Dropped' })
  assert.deepEqual(taskOnLine('- [?] Odd'), { level: 0, status: 'todo', text: 'Odd' })
  assert.equal(taskOnLine('- plain'), null)
})

test('makes tasks in a row one segment, apart from the prose, their links as bold text', () => {
  assert.deepEqual(noteSegments('Intro\n- [ ] One [[A]]\n\n- [/] Two\nAfter'), [
    { kind: 'markdown', text: 'Intro' },
    { kind: 'tasks', items: [{ level: 0, status: 'todo', text: 'One **A**' }, { level: 0, status: 'doing', text: 'Two' }] },
    { kind: 'markdown', text: 'After' }
  ])
})

test('draws lines of file links alone where they are, one segment for lines in a row', () => {
  assert.deepEqual(noteSegments('Templates\n![[[V] Hours.json]]\n- [[plan.pdf|The plan]], [sheet](a.xlsx)\nSee [[x.pdf]] here', 'Docs/TODO.md'), [
    { kind: 'markdown', text: 'Templates' },
    {
      kind: 'files',
      items: [
        { label: '[V] Hours.json', target: '[V] Hours.json' },
        { label: 'The plan', target: 'plan.pdf' },
        { label: 'sheet', target: 'Docs/a.xlsx' }
      ]
    },
    { kind: 'rich', runs: [{ kind: 'text', text: 'See ' }, { kind: 'file', text: 'x.pdf', target: 'x.pdf' }, { kind: 'text', text: ' here' }] }
  ])
})

test('makes a mermaid block a diagram segment, keeping the block to show when it cannot be drawn', () => {
  assert.deepEqual(noteSegments('Before\n```mermaid\ngraph TD\nA --> B\n```\nAfter'), [
    { kind: 'markdown', text: 'Before' },
    { kind: 'diagram', code: 'graph TD\nA --> B', markdown: '```mermaid\ngraph TD\nA --> B\n```' },
    { kind: 'markdown', text: 'After' }
  ])
})
