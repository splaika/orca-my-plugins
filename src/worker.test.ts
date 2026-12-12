// The inbox's rules over an in-memory queue, and the worker appending to a real file.
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { addText, DAY_MS, parseUrls, type InboxStore, type QueueWriter } from './inbox'
import type { SentEntry } from './protocol'
import activate, { fileQueue } from './worker'

function memoryStore(history: SentEntry[] = []): InboxStore {
  return {
    getChatId: async () => 'chat-1',
    getHistory: async () => history,
    setHistory: async (h) => {
      history = h
    }
  }
}

function memoryQueue() {
  const lines: string[] = []
  const write: QueueWriter = async (line) => {
    lines.push(line)
  }
  return { write, lines }
}

test('reads http(s) URLs out of pasted text and keeps the rest aside', () => {
  const r = parseUrls('https://x.com/a/status/1\nfoo  <https://orca.dev/plugins/a/b> ftp://h/x、https://x.com/a/status/1#top')
  assert.deepEqual(r.urls, ['https://x.com/a/status/1', 'https://orca.dev/plugins/a/b'])
  assert.deepEqual(r.invalid, ['foo', 'ftp://h/x'])
})

test('each URL is one {"url","at"} line, newest first in the list', async () => {
  const q = memoryQueue()
  const now = Date.UTC(2026, 11, 12, 3, 4, 5)
  const r = await addText(q.write, memoryStore(), 'https://a.example/1 https://b.example/2', now)
  assert.deepEqual(r.sent, ['https://a.example/1', 'https://b.example/2'])
  assert.deepEqual(q.lines, [
    '{"url":"https://a.example/1","at":"2026-12-12T03:04:05.000Z"}',
    '{"url":"https://b.example/2","at":"2026-12-12T03:04:05.000Z"}'
  ])
  assert.deepEqual(r.history.map((h) => h.url), ['https://b.example/2', 'https://a.example/1'])
})

test('a URL accepted in the last 24 hours is not added again; after that it is', async () => {
  const q = memoryQueue()
  const store = memoryStore([{ url: 'https://a.example/1', sentAt: 1000 }])
  const again = await addText(q.write, store, 'https://a.example/1#x', 1000 + DAY_MS - 1)
  assert.deepEqual(again.duplicates, [{ url: 'https://a.example/1#x', sentAt: 1000 }])
  assert.equal(q.lines.length, 0)
  const later = await addText(q.write, store, 'https://a.example/1', 1000 + DAY_MS)
  assert.deepEqual(later.sent, ['https://a.example/1'])
})

test('a write that fails is reported and kept out of the list', async () => {
  const write: QueueWriter = async () => {
    throw new Error('EACCES')
  }
  const r = await addText(write, memoryStore(), 'https://a.example/1', 5)
  assert.deepEqual(r.failed, [{ url: 'https://a.example/1', message: 'EACCES' }])
  assert.deepEqual(r.history, [])
})

test('the worker creates the folder and appends lines to queue.jsonl', async () => {
  const base = await mkdtemp(join(tmpdir(), 'verdict-inbox-'))
  const dir = join(base, 'verdict-inbox')
  try {
    const host = mockHost()
    const worker = await mountWorker(
      { default: (orca: Parameters<typeof activate>[0]) => activate(orca, fileQueue(dir), async () => ({ ok: true })) },
      { host }
    )
    await worker.request('inbox.send', { text: 'https://orca.dev/plugins/atoy0m0/orca-worker-explorer' })
    await worker.request('inbox.send', { text: 'https://a.example/2' })
    const lines = (await readFile(join(dir, 'queue.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
    assert.deepEqual(lines.map((l) => l.url), ['https://orca.dev/plugins/atoy0m0/orca-worker-explorer', 'https://a.example/2'])
    assert.ok(lines.every((l) => typeof l.at === 'string' && !Number.isNaN(Date.parse(l.at))))
    assert.deepEqual(worker.refusals, [])
    await worker.deactivate()
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
