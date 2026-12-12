import { assert, test } from 'orca/testing'
import { collectActions, openChat, statusFor, type OrcaRunner } from './collect'

const ok = (result: unknown) => ({ ok: true, result })

const runner: OrcaRunner = async (args) => {
  const a = args.join(' ')
  if (a === 'bot list --json') return ok({ bots: [{ name: 'Curator' }, { name: 'Vital' }, { name: 'Broken' }] })
  if (a.includes('--bot Curator') && a.startsWith('bot item list'))
    return ok({
      items: [
        {
          number: 81,
          title: 'Relay の往復',
          status: 'needs_you',
          chat: { id: 'c1', kind: 'chat', title: 'A2A' },
          question: {
            gist: '残りは2つ',
            text: '残りは2つ\n\n置けましたか？',
            decisions: [{ question: '置けましたか？', replies: [{ label: 'はい' }, { label: 'まだ' }] }]
          },
          lastActivityAt: 5,
          createdAt: 1
        }
      ]
    })
  if (a.includes('--bot Vital')) return ok({ items: [] })
  if (a.includes('--bot Broken')) return { ok: false, error: { code: 'x', message: 'bot がいません' } }
  if (a.startsWith('bot chats open')) return args[3] === 'gone' ? { ok: false, error: { message: '閉じた会話' } } : ok({})
  throw new Error(`unexpected ${a}`)
}

test('collects needs-you items from every bot and keeps going past a failing one', async () => {
  const answer = await collectActions(runner, 100)
  assert.deepEqual(answer.bots, ['Curator', 'Vital', 'Broken'])
  assert.deepEqual(answer.failures, [{ bot: 'Broken', message: 'bot がいません' }])
  assert.deepEqual(answer.actions, [
    {
      key: 'Curator#81',
      bot: 'Curator',
      number: 81,
      title: 'Relay の往復',
      question: '残りは2つ',
      decisions: [{ question: '置けましたか？', options: ['はい', 'まだ'] }],
      chat: { id: 'c1', title: 'A2A', kind: 'chat' },
      updatedAt: 5,
      createdAt: 1
    }
  ])
})

test('opens a chat and reports why one cannot be opened', async () => {
  assert.deepEqual(await openChat(runner, 'Curator', 'c1'), { opened: true })
  assert.deepEqual(await openChat(runner, 'Curator', 'gone'), { opened: false, message: '閉じた会話' })
})

test('status bar shows the needs-you total, a quiet 0, or ? when the read failed', async () => {
  const answer = await collectActions(runner, 100)
  assert.deepEqual(statusFor(answer).text, 'あなた待ち 1')
  assert.deepEqual(statusFor(answer).tone, 'warning')
  assert.ok(statusFor(answer).tooltip.includes('Broken'))
  const none = statusFor({ ...answer, actions: [], failures: [] })
  assert.deepEqual([none.text, none.tone], ['あなた待ち 0', 'neutral'])
  assert.deepEqual(statusFor(null, 'x').text, 'あなた待ち ?')
})
