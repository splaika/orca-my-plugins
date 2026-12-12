import { assert, mockHost, mount, test } from 'orca/testing'
import { sampleAnswer } from './fixtures'
import * as panel from './panel'

test('lists needs-you actions newest first with bot and chat', async () => {
  const opened: unknown[] = []
  const host = mockHost({
    requests: {
      'actions.list': () => sampleAnswer,
      'actions.openChat': (input) => {
        opened.push(input)
        return { opened: true }
      }
    }
  })
  const view = await mount(panel, { host })
  const text = JSON.stringify(view.tree())
  assert.ok(text.includes('あなた待ち'))
  assert.ok(text.includes('会話：A2A方式でOrca同士をPC間連携する方法'))
  assert.ok(text.includes('会話：ホーム'))
  assert.ok(text.includes('選択肢：全部閉じる ／ 残す ／ 一つずつ見る'))
  // Newest first: Steward (3h) before Ledger (20h) before Curator (120h).
  assert.ok(text.indexOf('作業場所') < text.indexOf('領収書'))
  assert.ok(text.indexOf('領収書') < text.indexOf('Relay 経由'))
  // Untouched over 3 days is flagged.
  assert.ok(text.includes('3日以上'))

  await view.press({ text: '自宅PCと会社PCの bot が Relay 経由で依頼と返事を受け渡す' })
  assert.deepEqual(opened, [{ bot: 'Curator', chatId: 'c-81' }])
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('shows an empty state when nothing waits', async () => {
  const host = mockHost({ requests: { 'actions.list': () => ({ ...sampleAnswer, actions: [] }) } })
  const view = await mount(panel, { host })
  assert.ok(JSON.stringify(view.tree()).includes('あなた待ちはありません'))
  await view.unmount()
})
