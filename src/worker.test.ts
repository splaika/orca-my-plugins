import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { SAMPLE_URL } from './fixtures'
import type { Documents } from './model'
import { BoardError } from './reader'
import { start, type Deps } from './worker'

async function withWorker(
  settings: Record<string, string>,
  read: Deps['read'],
  run: (request: (name: 'board.get' | 'board.refresh') => Promise<any>, dataDir: string) => Promise<void>
) {
  const dataDir = await mkdtemp(join(tmpdir(), 'sanbo-board-'))
  const main = { default: (orca: OrcaWorkerApi) => start(orca, { dataDir, read, now: () => 1000 }) }
  const worker = await mountWorker(main, { host: mockHost({ settings }) })
  try {
    await run((name) => worker.request(name), dataDir)
  } finally {
    await worker.deactivate()
    await rm(dataDir, { recursive: true })
  }
}

const one: Documents = { tasks: { a: { title: 'A', status: 'todo', due: '2026-12-16', project: 'x' } } }

test('reads, keeps a copy, and still shows it when the next read fails', async () => {
  let fail = false
  const read = async () => {
    if (fail) throw new BoardError('no_server', 'down')
    return one
  }
  await withWorker({ boardUrl: SAMPLE_URL }, read, async (request) => {
    assert.deepEqual(await request('board.get'), { snapshot: null, boardUrl: SAMPLE_URL, problem: null })
    const good = await request('board.refresh')
    assert.equal(good.snapshot.tasks[0].title, 'A')
    assert.equal(good.snapshot.readAt, 1000)
    fail = true
    const bad = await request('board.refresh')
    assert.deepEqual(bad, { ...good, problem: { code: 'no_server', detail: 'down' } })
  })
})

test('shares one read between panels that ask at once', async () => {
  let reads = 0
  const read = async () => {
    reads++
    return one
  }
  await withWorker({ boardUrl: SAMPLE_URL }, read, async (request) => {
    await Promise.all([request('board.refresh'), request('board.refresh')])
    assert.equal(reads, 1)
  })
})

test('takes the address and project names from the local file when the setting is empty', async () => {
  await withWorker({}, async () => one, async (request, dataDir) => {
    assert.equal((await request('board.refresh')).problem.code, 'no_url')
    // With the byte order mark PowerShell adds.
    await writeFile(join(dataDir, 'config.json'), `﻿${JSON.stringify({ boardUrl: SAMPLE_URL, projectNames: { x: 'X社' } })}`, 'utf8')
    const a = await request('board.refresh')
    assert.equal(a.problem, null)
    assert.equal(a.snapshot.tasks[0].project, 'X社')
  })
})

test('refuses an address that is not a claude.ai artifact', async () => {
  await withWorker({ boardUrl: 'https://example.com/' }, async () => one, async (request) => {
    const a = await request('board.refresh')
    assert.deepEqual([a.problem.code, a.boardUrl], ['bad_url', null])
  })
})
