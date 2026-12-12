import { assert, test } from 'orca/testing'
import { joinNotePath } from './paths'

test('joins a Markdown link to the note it is written in', () => {
  assert.equal(joinNotePath('A/B/note.md', 'other.md'), 'A/B/other.md')
  assert.equal(joinNotePath('A/B/note.md', './../C/x.md'), 'A/C/x.md')
  assert.equal(joinNotePath('A/B/note.md', '/Top.md'), 'Top.md')
})
