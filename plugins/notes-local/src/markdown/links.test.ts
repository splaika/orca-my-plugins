import { assert, test } from 'orca/testing'
import { fileLinks, noteLinks, replaceWikilinks } from './links'

test('shows wikilinks as bold text and embeds as a note', () => {
  assert.equal(replaceWikilinks('[[A]] [[B|bee]] [[C#Part]] ![[pic.png]]'), '**A** **bee** **C#Part** *(pic.png)*')
})

test('lists each linked note once, Markdown links by their vault path, leaving embeds and code out', () => {
  const text = [
    'See [[Release (ABC-123)]], [[Docs/TODO|the todo]] and [[Release (ABC-123)#Scope]]. ![[diagram.png]]',
    'Also [the plan](../Plans/Q1%20plan.md#Goals), [web](https://example.com/x.md) and [pic](a.png).',
    '`[[In code]]` %% [[In a comment]] %%',
    '```',
    '[[In a fence]]',
    '```'
  ].join('\n')
  assert.deepEqual(noteLinks(text, 'Docs/TODO.md'), [
    { label: 'Release (ABC-123)', target: 'Release (ABC-123)' },
    { label: 'Docs/TODO', target: 'Docs/TODO' },
    { label: 'the plan', target: 'Plans/Q1 plan.md' }
  ])
})

test('reads a wikilink whose target holds a bracket, and lists only notes among the links', () => {
  assert.equal(replaceWikilinks('[[[V] Hours.json]]'), '**[V] Hours.json**')
  assert.deepEqual(noteLinks('[[[V] Hours.json]] [[Plan]] [[v1.2]]', 'x.md'), [
    { label: 'Plan', target: 'Plan' },
    { label: 'v1.2', target: 'v1.2' }
  ])
})

test('lists the files the text mentions, but not its drawn images, its notes or the lines of files alone', () => {
  const text = '![[[V] Hours.json]]\nSee [[plan.pdf|The plan]] [[Note]] ![[pic.png]]\n[sheet](../files/a%20b.xlsx) and [web](https://x.y/c.pdf)\n`[[code.json]]`'
  assert.deepEqual(fileLinks(text, 'Docs/TODO.md'), [
    { label: 'The plan', target: 'plan.pdf' },
    { label: 'sheet', target: 'files/a b.xlsx' }
  ])
})
