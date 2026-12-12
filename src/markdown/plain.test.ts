import { assert, test } from 'orca/testing'
import { plainSnippet } from './plain'

test('shows a search hit as plain text, half a link at its end included', () => {
  assert.equal(plainSnippet('…the builds. ### Inspector de **pedidos** Ticket: [GLCG-16694](https://guess.atlassian.net…'), '…the builds. Inspector de pedidos Ticket: GLCG-16694')
  assert.equal(plainSnippet('- [ ] See [[Release|the release]] and `code`'), 'See the release and code')
})
