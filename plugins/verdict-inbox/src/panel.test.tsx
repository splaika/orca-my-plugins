// `orca plugin test .` runs this in Node with the same runtime and checks Orca uses.
import { assert, mockHost, mount, test } from 'orca/testing'
import { emptyState, NOW, usedState } from './fixtures'
import * as panel from './panel'
import type { SendResult } from './protocol'

test('one input: Enter adds what is pasted, says it was accepted, and lists it', async () => {
  const asked: unknown[] = []
  const host = mockHost({
    requests: {
      'inbox.state': () => emptyState,
      'inbox.send': (input): SendResult => {
        asked.push(input)
        return {
          ...usedState,
          sent: ['https://orca.dev/plugins/atoy0m0/orca-worker-explorer'],
          duplicates: [{ url: 'https://x.com/someone/status/1866000000000000000', sentAt: NOW - 95 * 60 * 1000 }],
          invalid: ['hello'],
          failed: []
        }
      }
    }
  })
  const view = await mount(panel, { host })
  assert.equal(view.findAll({ type: 'Input' }).length, 1)
  assert.ok(JSON.stringify(view.tree()).includes('まだありません'))
  await view.type({ label: '判定してほしい URL' }, 'https://orca.dev/plugins/atoy0m0/orca-worker-explorer hello', { submit: true })
  assert.deepEqual(asked, [{ text: 'https://orca.dev/plugins/atoy0m0/orca-worker-explorer hello' }])
  const text = JSON.stringify(view.tree())
  assert.ok(text.includes('受け付けました。5分以内に判定の会話に返事が出ます'))
  assert.ok(text.includes('受け付け済みなので、もう一度は入れませんでした：x.com'))
  assert.ok(text.includes('URL ではないので入れませんでした：hello'))
  assert.ok(text.includes('orca.dev/plugins/atoy0m0/orca-worker-explorer'))
  assert.ok(!/webhook/i.test(text))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('opens the chat from the link', async () => {
  let opened = 0
  const host = mockHost({
    requests: {
      'inbox.state': () => usedState,
      'inbox.openChat': () => {
        opened++
        return { opened: true }
      }
    }
  })
  const view = await mount(panel, { host })
  await view.press({ text: '会話を開く' })
  assert.equal(opened, 1)
  await view.unmount()
})
