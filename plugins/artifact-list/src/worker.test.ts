import { test, assert, mockHost, mountWorker } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { createWorker, type IndexerLike, type IndexerOpts } from './worker.ts'
import { CliError } from './cli.ts'
import type { PathsEnv } from './paths.ts'
import type { Item } from './types.ts'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { CaptureIo } from './thumbs.ts'

const rows = [
  { id: 'w1', kind: 'worktree', name: 'main', projectId: 'p1', path: 'C:/dev/app', branch: 'refs/heads/main', hostId: 'local' },
  { id: 'w2', kind: 'worktree', name: 'feat', projectId: 'p1', path: 'C:/wt/feat', branch: 'refs/heads/feat', hostId: 'local' }
]

const item = (key: string, url: string): Item => ({
  key, kind: 'claude', url, title: key, firstSeenAt: 1, updatedAt: 2, publishCount: 1, versions: [], sessionIds: [], lastCwd: 'C:/dev/app'
})

type ScanResult = { failed?: number; cacheWriteError?: string }

function fakeIndexer() {
  const state = {
    scans: [] as { roots: string[] | null; finish(changed?: boolean, extra?: ScanResult): void; fail(e: Error): void; signal?: AbortSignal }[],
    rev: 1,
    cleared: 0,
    items: [item('claude:a', 'https://claude.ai/code/artifact/a'), item('visual:c/x.html', 'file:///C:/x.html')]
  }
  const indexer: IndexerLike = {
    async load() {},
    scan(roots, signal) {
      return new Promise((resolve, reject) => {
        state.scans.push({
          roots,
          signal,
          finish: (changed = true, extra = {}) => {
            if (changed) state.rev++
            resolve({ changed, filesRead: 1, ...extra })
          },
          fail: reject
        })
      })
    },
    query: () => ({ items: state.items, sessions: {} }),
    async clear() {
      state.cleared++
    },
    get rev() {
      return state.rev
    },
    get lastIndexedAt() {
      return null
    }
  }
  return { indexer, state }
}

type SetupOpts = {
  runCli?: (args: string[]) => Promise<unknown>
  /** A waiting CLI process is ready, so commands are quick. */
  quick?: boolean
  config?: Record<string, number>
  ctx?: unknown
  settings?: Record<string, string | boolean>
  /** What the plugin's storage holds before the worker starts. */
  storage?: Record<string, unknown>
  /** Projects folders that exist (default: ~/.claude/projects). */
  existing?: string[]
  query?: IndexerLike['query']
  /** Extra host method overrides. */
  results?: Record<string, unknown>
  thumbIo?: { io?: CaptureIo }
  thumbsDir?: string
  chatScratchDir?: string
  /** Files that exist for the visual check (default: every file). */
  fileExists?: (p: string) => boolean
  fileChangedAt?: (p: string) => number | null
  /** Records default-browser opens; absent = the worker has no external opener. */
  external?: string[]
  /** Text of files the worker reads (bot.json). */
  files?: Record<string, string>
  /** Records files sent to the Recycle Bin (the real trasher is never reached in tests). */
  trashed?: string[]
  trashFails?: boolean
}

async function setup(opts: SetupOpts = {}) {
  const fx = fakeIndexer()
  if (opts.query) fx.indexer.query = opts.query
  const cliCalls: { args: string[]; timeout: number; cliPath?: string }[] = []
  const created: IndexerOpts[] = []
  const existing = new Set<string>(opts.existing ?? ['/home/u/.claude/projects'])
  const pathsEnv: PathsEnv = {
    home: '/home/u',
    platform: 'linux',
    env: {},
    exists: (p) => existing.has(p),
    readText: (p) => opts.files?.[p] ?? null
  }
  let killed = 0
  const w = createWorker({
    createIndexer: (o) => {
      created.push(o)
      return fx.indexer
    },
    runCli: async (args, timeout, cliPath) => {
      cliCalls.push({ args, timeout, cliPath })
      return opts.runCli ? opts.runCli(args) : {}
    },
    killCli: () => void killed++,
    ...(opts.quick ? { warmCli: async () => true } : {}),
    config: { throttleMs: 20, debounceMs: 30, staleMs: 60_000, tabPollMs: 2, primeDelayMs: 1, ...opts.config },
    pathsEnv,
    thumbsDir: opts.thumbsDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'worker-thumbs-')),
    thumbIo: opts.thumbIo,
    fileExists: opts.fileExists ?? (() => true),
    fileChangedAt: opts.fileChangedAt ?? (() => null),
    chatScratchDir: opts.chatScratchDir ?? path.join(os.tmpdir(), 'no-such-chat-scratch'),
    checkFile: async () => {},
    trashFile: async (f: string) => {
      if (opts.trashFails) throw new Error('bin is full')
      opts.trashed?.push(f)
      return { recycled: true }
    },
    ...(opts.external ? { openExternal: async (url: string) => void opts.external!.push(url) } : {})
  })
  const host = mockHost({
    results: {
      'workspace.readContext': opts.ctx === undefined ? { workspaceId: 'w1', branch: 'main', displayName: 'main', terminals: [] } : opts.ctx,
      'workspace.list': { workspaces: rows, truncated: false },
      ...opts.results
    },
    settings: opts.settings,
    storage: opts.storage as never
  })
  let orca!: OrcaWorkerApi
  const worker = await mountWorker(
    {
      default: (o: OrcaWorkerApi) => {
        orca = o
        return w.activate(o)
      },
      deactivate: w.deactivate
    },
    { host }
  )
  return { fx, cliCalls, worker, host, w, orca, created, existing, killed: () => killed }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const end = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > end) throw new Error('waitFor timed out')
    await sleep(5)
  }
}

type Post = { event: string; payload?: unknown }
const lastIndexing = (posts: readonly Post[]): boolean | undefined =>
  (posts[posts.length - 1]?.payload as { indexing?: boolean } | undefined)?.indexing
const idle = (posts: readonly Post[]) => () => lastIndexing(posts) === false

test('list answers at once while the scan is pending, then posts changed', async () => {
  const { fx, worker } = await setup()
  const res = await worker.request('artifacts.list', { scope: 'repo' })
  assert.equal(res.indexing, true)
  assert.equal(res.items.length, 2)
  assert.deepEqual(res.context.worktrees.map((w) => w.path), ['C:/dev/app', 'C:/wt/feat'])
  assert.deepEqual(fx.state.scans[0].roots, ['C:/dev/app', 'C:/wt/feat'])
  assert.ok(worker.posts.some((p) => (p.payload as { indexing: boolean }).indexing === true)) // scan-start post
  fx.state.scans[0].finish()
  await waitFor(idle(worker.posts))
  const last = worker.posts[worker.posts.length - 1].payload as { rev: number; indexing: boolean }
  assert.equal(last.indexing, false)
  assert.equal(last.rev, 2)
  await worker.deactivate()
})

test('a second list does not start another scan while fresh', async () => {
  const { fx, worker } = await setup()
  await worker.request('artifacts.list', { scope: 'repo' })
  fx.state.scans[0].finish()
  await waitFor(idle(worker.posts))
  const res = await worker.request('artifacts.list', { scope: 'worktree' })
  assert.equal(res.indexing, false)
  assert.equal(fx.state.scans.length, 1)
  await worker.deactivate()
})

test('list without a focused workspace returns an error response, not a throw', async () => {
  const { worker } = await setup({ ctx: null })
  const res = await worker.request('artifacts.list', { scope: 'repo' })
  assert.equal(res.error, 'ワークスペースが選ばれていません')
  assert.deepEqual(res.items, [])
  await worker.deactivate()
})

test('scope "all" (the default) lists everything with no workspace focused and scans every folder', async () => {
  const { fx, worker } = await setup({ ctx: null })
  const res = await worker.request('artifacts.list', {} as never)
  assert.equal(res.scope, 'all')
  assert.equal(res.error, undefined)
  assert.equal(res.items.length, 2)
  assert.equal(fx.state.scans[0].roots, null)
  fx.state.scans[0].finish()
  await waitFor(idle(worker.posts))
  await worker.request('artifacts.list', { scope: 'all' })
  assert.equal(fx.state.scans.length, 1) // fresh: no second scan
  await worker.deactivate()
})

test('scope "all" names each item\'s Bot from its folder\'s bot.json, else the workspace or folder name', async () => {
  const items: Item[] = [
    { ...item('claude:a', 'https://claude.ai/code/artifact/a'), lastCwd: '/home/u/.orca/bots/new-bot' },
    { ...item('claude:b', 'https://claude.ai/code/artifact/b'), lastCwd: '/home/u/.orca/bots/new-bot/sub' },
    { ...item('claude:c', 'https://claude.ai/code/artifact/c'), lastCwd: '/home/u/.orca/bots/ghost' },
    { ...item('claude:d', 'https://claude.ai/code/artifact/d'), lastCwd: 'C:/dev/app/src' },
    { ...item('claude:e', 'https://claude.ai/code/artifact/e'), lastCwd: '/home/u/Vault' }
  ]
  const { worker } = await setup({
    ctx: null,
    query: () => ({ items, sessions: {} }),
    files: { '/home/u/.orca/bots/new-bot/bot.json': JSON.stringify({ id: 'x', name: 'Curator' }) }
  })
  const res = await worker.request('artifacts.list', { scope: 'all' })
  assert.deepEqual(
    res.items.map((i) => i.source),
    [
      { kind: 'bot', name: 'Curator' },
      { kind: 'bot', name: 'Curator' },
      { kind: 'bot', name: 'ghost' },
      { kind: 'project', name: 'app' }, // workspace "main" is only its branch name: the folder name is used
      { kind: 'project', name: 'Vault' }
    ]
  )
  assert.deepEqual(res.sources, [
    { kind: 'bot', name: 'Curator', count: 2 },
    { kind: 'bot', name: 'ghost', count: 1 },
    { kind: 'project', name: 'app', count: 1 },
    { kind: 'project', name: 'Vault', count: 1 }
  ])
  await worker.deactivate()
})

test('list rejects an invalid scope', async () => {
  const { worker } = await setup()
  await assert.rejects(worker.request('artifacts.list', { scope: 'nope' } as never), /scope/)
  await worker.deactivate()
})

test('open builds the exact CLI args for the focused worktree', async () => {
  const { worker, cliCalls } = await setup()
  const r = await worker.request('artifacts.open', { key: 'claude:a' })
  assert.deepEqual(r, { ok: true, where: 'orca' })
  assert.deepEqual(cliCalls[0].args, ['tab', 'create', '--url', 'https://claude.ai/code/artifact/a', '--worktree', 'path:C:/dev/app', '--focus'])
  assert.equal(cliCalls[0].timeout, 15000)
  const v = await worker.request('artifacts.open', { key: 'visual:c/x.html' })
  assert.deepEqual(v, { ok: true, where: 'orca' })
  assert.equal(cliCalls[1].args[3], 'file:///C:/x.html')
  await worker.deactivate()
})

test('open shows the created tab with --focus in one CLI run; an Orca without that flag gets tab switch', async () => {
  const ok = await setup({ runCli: async (args) => (args[1] === 'create' ? { browserPageId: 'page-3' } : { switched: 1 }) })
  assert.deepEqual(await ok.worker.request('artifacts.open', { key: 'visual:c/x.html' }), { ok: true, where: 'orca' })
  assert.deepEqual(ok.cliCalls.map((c) => c.args[1]), ['create', 'list']) // the list only learns the redirected id, in the background
  assert.equal(ok.cliCalls[0].args.at(-1), '--focus')
  await ok.worker.deactivate()

  const old = await setup({
    runCli: async (args) => {
      if (args[1] === 'create' && args.includes('--focus')) throw new CliError('cli_failed', 'Unknown flag --focus for command: tab create')
      if (args[1] === 'create') return { browserPageId: 'page-4' }
      throw new CliError('cli_failed', 'no such tab') // a failed focus still counts as opened
    }
  })
  assert.deepEqual(await old.worker.request('artifacts.open', { key: 'visual:c/x.html' }), { ok: true, where: 'orca' })
  assert.deepEqual(old.cliCalls.map((c) => c.args[1]), ['create', 'create', 'switch', 'list'])
  assert.deepEqual(old.cliCalls[2].args, ['tab', 'switch', '--page', 'page-4', '--worktree', 'path:C:/dev/app', '--focus'])
  await old.worker.request('artifacts.open', { key: 'claude:a' })
  assert.deepEqual(old.cliCalls.slice(4).map((c) => c.args[1]), ['create', 'switch', 'list'], 'the missing flag is remembered')
  await old.worker.deactivate()
})

test('open beside splits right when no item is open yet; an unknown mode is rejected before the CLI', async () => {
  const s = await setup({ runCli: async (args) => (args[1] === 'create' ? { browserPageId: 'page-5' } : args[1] === 'list' ? { tabs: [] } : { switched: 1 }) })
  assert.deepEqual(await s.worker.request('artifacts.open', { key: 'visual:c/x.html', mode: 'beside' }), { ok: true, where: 'orca' })
  assert.deepEqual(s.cliCalls.map((c) => c.args[1]), ['list', 'create', 'list'])
  assert.deepEqual(s.cliCalls[1].args.slice(-3), ['--split', 'right', '--focus'])
  const before = s.cliCalls.length
  await assert.rejects(s.worker.request('artifacts.open', { key: 'visual:c/x.html', mode: 'float' } as never), /mode/)
  assert.equal(s.cliCalls.length, before)
  await s.worker.deactivate()
})

test('open passes CLI error messages through as reasons', async () => {
  const hint = 'Orca CLI not found. Set its path in the plugin settings ("Orca CLI path").'
  const missing = await setup({ runCli: async () => { throw new CliError('cli_not_found', hint) } })
  assert.deepEqual(await missing.worker.request('artifacts.open', { key: 'claude:a' }), { ok: false, reason: hint })
  const failed = await setup({ runCli: async () => { throw new CliError('cli_failed', 'worktree not found') } })
  assert.deepEqual(await failed.worker.request('artifacts.open', { key: 'claude:a' }), {
    ok: false,
    reason: 'Orca の中で開けませんでした（worktree not found）'
  })
  const r3 = await failed.worker.request('artifacts.open', { key: 'claude:zzz' })
  assert.equal(r3.ok, false)
  assert.equal(failed.cliCalls.length, 1)
})

test('open reports a configured CLI path that does not exist, and a .cmd shim, by their own messages', async () => {
  const gone = 'Configured Orca CLI path does not exist: D:\\nope\\orca.exe'
  const a = await setup({ runCli: async () => { throw new CliError('cli_not_found', gone) } })
  assert.deepEqual(await a.worker.request('artifacts.open', { key: 'claude:a' }), { ok: false, reason: gone })
  const cmd = 'The CLI path must point to orca.exe, not a .cmd shim'
  const b = await setup({ runCli: async () => { throw new CliError('cli_invalid', cmd) } })
  assert.deepEqual(await b.worker.request('artifacts.open', { key: 'claude:a' }), { ok: false, reason: `Orca の中で開けませんでした（${cmd}）` })
})

test('with no workspace focused, open uses the folder of the Bot or workspace that made the item', async () => {
  const items: Item[] = [
    { ...item('claude:bot', 'https://claude.ai/code/artifact/bot'), lastCwd: '/home/u/.orca/bots/new-bot' },
    { ...item('claude:wt', 'https://claude.ai/code/artifact/wt'), lastCwd: 'C:/wt/feat/sub' }
  ]
  const none = await setup({ ctx: null, query: () => ({ items, sessions: {} }) })
  assert.deepEqual(await none.worker.request('artifacts.open', { key: 'claude:bot' }), { ok: true, where: 'orca' })
  assert.equal(none.cliCalls[0].args[5], 'path:/home/u/.orca/bots/new-bot')
  assert.deepEqual(await none.worker.request('artifacts.open', { key: 'claude:wt' }), { ok: true, where: 'orca' })
  assert.equal(none.cliCalls[1].args[5], 'path:C:/wt/feat')
  await none.worker.deactivate()
})

test('the focused workspace is tried first, then the item\'s own folder, then the default browser', async () => {
  const items: Item[] = [{ ...item('claude:bot', 'https://claude.ai/code/artifact/bot'), lastCwd: '/home/u/.orca/bots/nest' }]
  const external: string[] = []
  const s = await setup({
    query: () => ({ items, sessions: {} }),
    external,
    runCli: async () => {
      throw new CliError('cli_failed', 'no window')
    }
  })
  const r = await s.worker.request('artifacts.open', { key: 'claude:bot' })
  assert.deepEqual(r, { ok: true, where: 'external' })
  assert.deepEqual(s.cliCalls.map((c) => c.args[5]), ['path:C:/dev/app', 'path:/home/u/.orca/bots/nest'])
  assert.deepEqual(external, ['https://claude.ai/code/artifact/bot'])
  await s.worker.deactivate()

  const lone = await setup({ ctx: null, query: () => ({ items: [{ ...items[0], lastCwd: '' }], sessions: {} }), external: [] })
  const r2 = await lone.worker.request('artifacts.open', { key: 'claude:bot' })
  assert.deepEqual(r2, { ok: true, where: 'external' })
  assert.equal(lone.cliCalls.length, 0)
  await lone.worker.deactivate()
})

test('a chat visual whose file is gone is listed as missing and not opened', async () => {
  const vis: Item = { ...item('visual:c/x.html', 'file:///C:/x.html'), kind: 'visual', filePath: 'C:/x.html', missing: true }
  const s = await setup({ fileExists: () => false, query: () => ({ items: [vis], sessions: {} }) })
  assert.equal((await s.worker.request('artifacts.list', { scope: 'all' })).items[0].missing, true)
  const r = await s.worker.request('artifacts.open', { key: 'visual:c/x.html' })
  assert.equal(r.ok, false)
  assert.match(r.reason ?? '', /ファイルが消えています/)
  assert.equal(s.cliCalls.length, 0)
  await s.worker.deactivate()
})

test('open failure paths never call the CLI', async () => {

  const bad = await setup()
  bad.fx.state.items.push(item('claude:evil', 'https://evil.example/artifact/x'), item('claude:js', 'javascript:alert(1)'))
  for (const key of ['claude:evil', 'claude:js']) {
    const r = await bad.worker.request('artifacts.open', { key })
    assert.equal(r.ok, false)
    assert.match(r.reason ?? '', /以外は開きません/)
  }
  assert.equal(bad.cliCalls.length, 0)

  const broken = await setup({ query: () => { throw new Error('index exploded') } })
  const r4 = await broken.worker.request('artifacts.open', { key: 'claude:a' })
  assert.equal(r4.ok, false)
  assert.match(r4.reason ?? '', /index exploded/)
  assert.equal(broken.cliCalls.length, 0)
})

test('pin persists in storage, is capped, and shows in list', async () => {
  const { worker, host } = await setup()
  assert.deepEqual(await worker.request('artifacts.pin', { key: 'claude:a', pinned: true }), { pins: ['claude:a'] })
  assert.deepEqual(await worker.request('artifacts.pin', { key: 'claude:b', pinned: true }), { pins: ['claude:a', 'claude:b'] })
  assert.deepEqual(host.data().storage.pins, ['claude:a', 'claude:b'])
  assert.deepEqual((await worker.request('artifacts.list', { scope: 'repo' })).pins, ['claude:a', 'claude:b'])
  assert.deepEqual(await worker.request('artifacts.pin', { key: 'claude:a', pinned: false }), { pins: ['claude:b'] })
  for (let i = 0; i < 510; i++) await worker.request('artifacts.pin', { key: `k${i}`, pinned: true })
  assert.equal((host.data().storage.pins as string[]).length, 500)
  await worker.deactivate()
})

test('concurrent pins both persist', async () => {
  const { worker, host } = await setup()
  const out = await Promise.all([
    worker.request('artifacts.pin', { key: 'claude:a', pinned: true }),
    worker.request('artifacts.pin', { key: 'claude:b', pinned: true }),
    worker.request('artifacts.pin', { key: 'claude:c', pinned: true })
  ])
  assert.deepEqual(out[2], { pins: ['claude:a', 'claude:b', 'claude:c'] })
  assert.deepEqual(host.data().storage.pins, ['claude:a', 'claude:b', 'claude:c'])
  await worker.deactivate()
})

test('a pin whose storage read fails rejects and keeps the stored pins; list flags the read error', async () => {
  const mem: Record<string, unknown> = { pins: ['claude:a'] }
  let failReads = true
  const { worker } = await setup({
    results: {
      'storage.get': (p: { key: string }) => {
        if (failReads) throw new Error('storage down')
        return { value: mem[p.key] ?? null }
      },
      'storage.set': (p: { key: string; value: unknown }) => {
        mem[p.key] = p.value
        return { ok: true }
      }
    }
  })
  await assert.rejects(worker.request('artifacts.pin', { key: 'claude:b', pinned: true }), /storage down/)
  assert.deepEqual(mem.pins, ['claude:a'])
  const res = await worker.request('artifacts.list', { scope: 'repo' })
  assert.deepEqual(res.pins, [])
  assert.equal(res.error, 'ピン留めを読めませんでした')
  failReads = false
  // the failed pin did not poison the queue
  assert.deepEqual(await worker.request('artifacts.pin', { key: 'claude:b', pinned: true }), { pins: ['claude:a', 'claude:b'] })
  await worker.deactivate()
})

test('refresh full clears the index and starts a scan; second refresh reports not started', async () => {
  const { fx, worker } = await setup()
  await worker.request('artifacts.list', { scope: 'repo' })
  fx.state.scans[0].finish()
  await waitFor(idle(worker.posts))
  assert.deepEqual(await worker.request('artifacts.refresh', { full: true }), { started: true })
  assert.equal(fx.state.cleared, 1)
  assert.equal(fx.state.scans.length, 2)
  assert.deepEqual(await worker.request('artifacts.refresh', {}), { started: false })
  await worker.deactivate()
})

test('refresh needs no workspace: it scans every folder', async () => {
  const none = await setup({ ctx: null })
  assert.deepEqual(await none.worker.request('artifacts.refresh', {}), { started: true })
  assert.equal(none.fx.state.scans[0].roots, null)
  await none.worker.deactivate()
})

test('refresh full during an in-flight scan: the late old scan neither clobbers state nor posts idle', async () => {
  const { fx, worker } = await setup()
  await worker.request('artifacts.list', { scope: 'repo' })
  const old = fx.state.scans[0]
  assert.deepEqual(await worker.request('artifacts.refresh', { full: true }), { started: true })
  assert.equal(old.signal?.aborted, true)
  assert.equal(fx.state.scans.length, 2)
  // the old scan settles late, with an error and with a "failed" count: both must be ignored
  old.finish(true, { failed: 3 })
  await sleep(60) // negative assertion: give the late settle time to misbehave
  assert.equal(lastIndexing(worker.posts), true)
  let res = await worker.request('artifacts.list', { scope: 'repo' })
  assert.equal(res.indexing, true)
  assert.equal(res.error, undefined)
  // the new scan completes normally
  fx.state.scans[1].finish(true)
  await waitFor(idle(worker.posts))
  res = await worker.request('artifacts.list', { scope: 'repo' })
  assert.equal(res.indexing, false)
  assert.equal(res.error, undefined)
  await worker.deactivate()
})

test('a late old scan failure after refresh full is not surfaced', async () => {
  const { fx, worker } = await setup()
  await worker.request('artifacts.list', { scope: 'repo' })
  const old = fx.state.scans[0]
  await worker.request('artifacts.refresh', { full: true })
  old.fail(new Error('old boom'))
  await sleep(40) // negative assertion
  const res = await worker.request('artifacts.list', { scope: 'repo' })
  assert.equal(res.error, undefined)
  assert.equal(res.indexing, true)
  await worker.deactivate()
})

test('a root that arrives while a scan runs is scanned next', async () => {
  const { fx, worker } = await setup()
  await worker.request('artifacts.list', { scope: 'worktree' })
  assert.deepEqual(fx.state.scans[0].roots, ['C:/dev/app'])
  await worker.request('artifacts.list', { scope: 'repo' }) // adds C:/wt/feat while scan 0 runs
  assert.equal(fx.state.scans.length, 1)
  fx.state.scans[0].finish()
  await waitFor(() => fx.state.scans.length === 2)
  assert.deepEqual(fx.state.scans[1].roots, ['C:/dev/app', 'C:/wt/feat'])
  fx.state.scans[1].finish(false)
  await waitFor(idle(worker.posts))
  assert.equal(fx.state.scans.length, 2)
  await worker.deactivate()
})

test('agent done is debounced into one scan; working is ignored; workspace.changed posts', async () => {
  const { fx, worker } = await setup()
  await worker.request('artifacts.list', { scope: 'repo' })
  fx.state.scans[0].finish()
  await waitFor(idle(worker.posts))
  const base = { workspaceId: 'w1', paneKey: 'p', receivedAt: 1 }
  await worker.emit('agent.status.changed', { ...base, state: 'working' })
  await sleep(60) // negative assertion: nothing may start
  assert.equal(fx.state.scans.length, 1)
  await worker.emit('agent.status.changed', { ...base, state: 'done' })
  await worker.emit('agent.status.changed', { ...base, state: 'waiting' })
  await waitFor(() => fx.state.scans.length === 2)
  await sleep(60) // negative assertion: the two events coalesced into one scan
  assert.equal(fx.state.scans.length, 2)
  fx.state.scans[1].finish(false)
  await waitFor(idle(worker.posts))
  const before = worker.posts.length
  await worker.emit('workspace.changed', { context: null })
  await waitFor(() => worker.posts.length > before)
  await worker.deactivate()
})

test('deactivate aborts the scan and kills CLI children', async () => {
  const { fx, worker, killed } = await setup()
  await worker.request('artifacts.list', { scope: 'repo' })
  await worker.deactivate()
  assert.equal(fx.state.scans[0].signal?.aborted, true)
  assert.equal(killed(), 1)
})

test('a failed scan surfaces as an error on the next list, and a clean scan clears it', async () => {
  const { fx, worker } = await setup()
  await worker.request('artifacts.list', { scope: 'repo' })
  fx.state.scans[0].fail(new Error('disk full'))
  await waitFor(idle(worker.posts))
  const res = await worker.request('artifacts.list', { scope: 'repo' })
  assert.match(res.error ?? '', /disk full/)
  await worker.request('artifacts.refresh', {})
  fx.state.scans[1].finish()
  await waitFor(idle(worker.posts))
  assert.equal((await worker.request('artifacts.list', { scope: 'repo' })).error, undefined)
  await worker.deactivate()
})

test('unreadable transcripts and cache write failures surface as errors; refresh full clears them', async () => {
  const { fx, worker } = await setup()
  await worker.request('artifacts.list', { scope: 'repo' })
  fx.state.scans[0].finish(true, { failed: 2 })
  await waitFor(idle(worker.posts))
  let res = await worker.request('artifacts.list', { scope: 'repo' })
  assert.match(res.error ?? '', /会話の記録 2 件を読めませんでした/)
  assert.match(res.error ?? '', /orca plugin logs/)

  await worker.request('artifacts.refresh', { full: true })
  res = await worker.request('artifacts.list', { scope: 'repo' })
  assert.equal(res.error, undefined) // cleared by refresh(full) before the new scan reports
  fx.state.scans[1].finish(true, { failed: 1, cacheWriteError: 'EACCES' })
  await waitFor(idle(worker.posts))
  res = await worker.request('artifacts.list', { scope: 'repo' })
  assert.match(res.error ?? '', /会話の記録 1 件を読めませんでした.*一覧の控えを保存できませんでした/)
  await worker.deactivate()
})

test('a cache write failure alone is reported', async () => {
  const { fx, worker } = await setup()
  await worker.request('artifacts.list', { scope: 'repo' })
  fx.state.scans[0].finish(false, { cacheWriteError: 'EACCES' })
  await waitFor(idle(worker.posts))
  const res = await worker.request('artifacts.list', { scope: 'repo' })
  assert.equal(res.error, '一覧の控えを保存できませんでした')
  await worker.deactivate()
})

test('no projects folder yields an actionable error naming the configured folders', async () => {
  const auto = await setup({ existing: [] })
  const r1 = await auto.worker.request('artifacts.list', { scope: 'repo' })
  assert.match(r1.error ?? '', /Claude の projects フォルダが見つかりません（探した場所: \/home\/u\/\.claude\/projects）/)
  assert.match(r1.error ?? '', /Claude の設定フォルダ/)
  const configured = await setup({ existing: [], settings: { claudeDirs: '/nope\n/also-missing' } })
  const r2 = await configured.worker.request('artifacts.list', { scope: 'repo' })
  assert.match(r2.error ?? '', /\/nope\/projects/)
  assert.match(r2.error ?? '', /設定のフォルダがありません: .*\/also-missing\/projects/)
})

test('projects dirs are recomputed at scan time; the indexer is rebuilt only when the set changed', async () => {
  const { fx, worker, created, existing } = await setup({
    settings: { claudeDirs: '/a\n/b' },
    existing: ['/a/projects']
  })
  assert.equal(created.length, 1)
  assert.deepEqual(created[0].projectsDirs, ['/a/projects'])
  await worker.request('artifacts.list', { scope: 'repo' })
  assert.equal(created.length, 1) // same dir set: no rebuild
  fx.state.scans[0].finish()
  await waitFor(idle(worker.posts))
  existing.add('/b/projects')
  await worker.request('artifacts.refresh', { full: true })
  assert.equal(created.length, 2)
  assert.deepEqual(created[1].projectsDirs, ['/a/projects', '/b/projects'])
  await worker.deactivate()
})

test('changing claudeDirs rebuilds the indexer and aborts the scan; changing cliPath does not', async () => {
  const { fx, worker, created, orca, cliCalls } = await setup()
  await worker.request('artifacts.list', { scope: 'repo' })
  await orca.settings.set('cliPath', 'D:\\x\\orca.exe')
  await sleep(40) // negative assertion: settle time for the change handler
  assert.equal(created.length, 1)
  assert.equal(fx.state.scans[0].signal?.aborted, false)
  await worker.request('artifacts.open', { key: 'claude:a' })
  assert.equal(cliCalls[0].cliPath, 'D:\\x\\orca.exe')

  await orca.settings.set('claudeDirs', '/home/u/.claude')
  await waitFor(() => created.length === 2)
  assert.equal(fx.state.scans[0].signal?.aborted, true)
  await worker.deactivate()
})

// ---- thumbnails

const SHOT = 'C:\\Temp\\orca-browser-screenshots\\u-screenshot.jpg'
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(800, 3)])
const dataUrlOf = (b: Buffer): string => `data:image/jpeg;base64,${b.toString('base64')}`

/** A CLI that behaves like Orca's for the capture pipeline: tab create gives a page id, the tab sits on `/code/artifact/a`. */
function captureCli(over: { path?: string } = {}) {
  return async (args: string[]): Promise<unknown> => {
    if (args[0] === 'tab') return { browserPageId: 'page-9' }
    if (args[0] === 'eval') {
      const withRect = args[4].includes('getBoundingClientRect')
      const p = over.path ?? '/code/artifact/a'
      return { result: JSON.stringify(withRect ? { path: p, r: { x: 0, y: 45, width: 800, height: 600 } } : { path: p }) }
    }
    if (args[0] === 'screenshot') return { path: SHOT }
    return {}
  }
}
const fakeThumbIo = (unlinked: string[] = []): { io: CaptureIo } => ({
  io: { readFile: async () => JPEG, unlink: async (p) => void unlinked.push(p), sleep: async () => {} }
})

test('open captures the opened claude tab in the background; list then fills Item.thumb; thumb answers raw', async () => {
  const unlinked: string[] = []
  const { worker } = await setup({ settings: { visualPreviews: true }, runCli: captureCli(), thumbIo: fakeThumbIo(unlinked) })
  const before = worker.posts.length
  assert.deepEqual(await worker.request('artifacts.open', { key: 'claude:a' }), { ok: true, where: 'orca' })
  await waitFor(() => unlinked.length > 0 && worker.posts.length > before)
  const list = await worker.request('artifacts.list', { scope: 'repo' })
  assert.equal(list.items.find((i) => i.key === 'claude:a')?.thumb, '2')
  assert.equal(list.items.find((i) => i.key === 'visual:c/x.html')?.thumb, undefined)
  const t = await worker.request('artifacts.thumb', { key: 'claude:a' })
  assert.equal(t.kind, 'raw')
  if (t.kind === 'raw') assert.deepEqual(t.crop, { x: 0, y: 45, w: 800, h: 600 })
  await worker.deactivate()
})

test('open does not wait for the capture and never stores when the tab path changed', async () => {
  const unlinked: string[] = []
  const { worker } = await setup({ settings: { visualPreviews: true }, runCli: captureCli({ path: '/chats/elsewhere' }), thumbIo: fakeThumbIo(unlinked) })
  assert.deepEqual(await worker.request('artifacts.open', { key: 'claude:a' }), { ok: true, where: 'orca' })
  await sleep(60) // negative assertion: settle time for the background capture
  const list = await worker.request('artifacts.list', { scope: 'repo' })
  assert.equal(list.items.find((i) => i.key === 'claude:a')?.thumb, undefined)
  const t = await worker.request('artifacts.thumb', { key: 'claude:a' }) // the failure reason is surfaced for an opened item
  assert.equal(t.kind === 'none' && /probe: tab is on \/chats\/elsewhere/.test(t.reason ?? ''), true)
  await worker.deactivate()
})

test('thumbStore validates the key, a pending raw for the rev, and the JPEG data URL', async () => {
  const unlinked: string[] = []
  const { worker } = await setup({ settings: { visualPreviews: true }, runCli: captureCli(), thumbIo: fakeThumbIo(unlinked) })
  const good = dataUrlOf(JPEG)
  assert.equal((await worker.request('artifacts.thumbStore', { key: 'claude:nope', rev: '2', dataUrl: good })).ok, false)
  assert.deepEqual(await worker.request('artifacts.thumbStore', { key: 'claude:a', rev: '2', dataUrl: good }), { ok: false, reason: 'No pending capture for that rev' })
  await worker.request('artifacts.open', { key: 'claude:a' })
  await waitFor(() => unlinked.length > 0)
  assert.equal((await worker.request('artifacts.thumbStore', { key: 'claude:a', rev: '3', dataUrl: good })).ok, false)
  assert.equal((await worker.request('artifacts.thumbStore', { key: 'claude:a', rev: '2', dataUrl: 'data:image/png;base64,AAAA' })).ok, false)
  const big = dataUrlOf(Buffer.concat([JPEG, Buffer.alloc(201 * 1024)]))
  assert.equal((await worker.request('artifacts.thumbStore', { key: 'claude:a', rev: '2', dataUrl: big })).ok, false)
  assert.deepEqual(await worker.request('artifacts.thumbStore', { key: 'claude:a', rev: '2', dataUrl: good }), { ok: true })
  assert.equal((await worker.request('artifacts.thumb', { key: 'claude:a' })).kind, 'ready')
  await worker.deactivate()
})

test('refresh full clears stored thumbs; visualPreviews=false disables thumbs and capture-on-open', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'worker-thumbs-'))
  const unlinked: string[] = []
  const on = await setup({ settings: { visualPreviews: true }, runCli: captureCli(), thumbIo: fakeThumbIo(unlinked), thumbsDir: dir })
  await on.worker.request('artifacts.open', { key: 'claude:a' })
  await waitFor(() => unlinked.length > 0)
  assert.ok(fs.readdirSync(dir).length > 0)
  await on.worker.request('artifacts.refresh', { full: true })
  assert.equal(fs.existsSync(dir), false)
  await on.worker.deactivate()

  const cliCalls: string[][] = []
  const off = await setup({ settings: { visualPreviews: 'false' }, runCli: async (a) => (cliCalls.push(a), captureCli()(a)) })
  await off.worker.request('artifacts.open', { key: 'claude:a' })
  await sleep(40) // negative assertion: settle time for a capture that must not start
  assert.deepEqual(cliCalls.map((c) => `${c[0]} ${c[1]}`), ['tab create', 'tab list'])
  assert.equal((await off.worker.request('artifacts.thumb', { key: 'visual:c/x.html' })).kind, 'none')
  await off.worker.deactivate()
})

test('visualPreviews setting parsing: off unless set; false-ish values turn previews off, everything else on', async () => {
  const reasonFor = async (value: string | boolean | undefined): Promise<string | undefined> => {
    const { worker } = await setup({ settings: value === undefined ? {} : { visualPreviews: value } })
    const t = await worker.request('artifacts.thumb', { key: 'visual:c/x.html' })
    await worker.deactivate()
    return t.kind === 'none' ? t.reason : undefined
  }
  for (const off of [undefined, false, 'false', 'FALSE', 'off', ' No ', '0']) assert.match((await reasonFor(off)) ?? '', /turned off/, String(off))
  for (const on of [true, 'true', 'on', '', 'yes']) assert.equal(/turned off/.test((await reasonFor(on)) ?? ""), false, String(on))
})

test('deactivate during a claude capture: nothing is stored and nothing is posted afterwards', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'worker-thumbs-'))
  const base = captureCli()
  let release!: () => void
  const gate = new Promise<void>((res) => (release = res))
  let atShot = false
  const unlinked: string[] = []
  const { worker } = await setup({
    thumbsDir: dir,
    settings: { visualPreviews: true },
    thumbIo: fakeThumbIo(unlinked),
    runCli: async (args) => {
      if (args[0] === 'screenshot') {
        atShot = true
        await gate
      }
      return base(args)
    }
  })
  await worker.request('artifacts.open', { key: 'claude:a' })
  await waitFor(() => atShot)
  const before = worker.posts.length
  await worker.deactivate()
  release()
  await sleep(60) // negative assertion: settle time for the aborted capture to unwind
  assert.equal(worker.posts.length, before)
  assert.deepEqual(fs.existsSync(dir) ? fs.readdirSync(dir) : [], [])
})

test('chat visuals with no transcript are listed under "会話の記録なし" after a full scan', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-scratch-'))
  fs.mkdirSync(path.join(dir, 'abcdef0123456789'))
  fs.mkdirSync(path.join(dir, 'abcdef0123456789', 'node_modules'))
  fs.writeFileSync(path.join(dir, 'abcdef0123456789', 'lone.html'), '<html><head><title> ひとりの図 &amp; Q&#65;&#x41; </title></head></html>')
  fs.writeFileSync(path.join(dir, 'abcdef0123456789', 'x.html'), '<p>indexed already</p>')
  fs.writeFileSync(path.join(dir, 'abcdef0123456789', 'node_modules', 'deep.html'), '<p/>')
  fs.writeFileSync(path.join(dir, 'abcdef0123456789', 'notes.txt'), 'x')
  const vis: Item = { ...item('visual:abcdef0123456789/x.html', 'file:///C:/x.html'), kind: 'visual' }
  const { fx, worker, cliCalls } = await setup({ ctx: null, chatScratchDir: dir, query: () => ({ items: [vis], sessions: {} }) })
  await worker.request('artifacts.list', { scope: 'all' })
  fx.state.scans[0].finish()
  await waitFor(idle(worker.posts))
  const res = await worker.request('artifacts.list', { scope: 'all' })
  const lone = res.items.find((i) => i.key === 'visual:abcdef0123456789/lone.html')
  assert.equal(res.items.length, 2)
  assert.equal(lone?.title, 'ひとりの図 & QAA')
  assert.equal(lone?.orphan, true)
  assert.deepEqual(lone?.source, { kind: 'project', name: '会話の記録なし' })
  // no workspace and no folder of its own: it goes to the default browser (none here, so it fails cleanly)
  const r = await worker.request('artifacts.open', { key: lone!.key })
  assert.equal(r.ok, false)
  assert.equal(cliCalls.length, 0)
  await worker.deactivate()
})

/**
 * A stand-in for Orca's tabs: `tab switch` fails for a page that is not open, as the real CLI does, and
 * claude.ai sends an artifact's address on to another id.
 */
function fakeTabs(open: { browserPageId: string; url: string; active: boolean }[] = []) {
  let n = 0
  return {
    open,
    runCli: async (args: string[]) => {
      if (args[1] === 'list') return { tabs: open.map((t) => ({ ...t })) }
      if (args[1] === 'create') {
        const id = `p${++n}`
        for (const t of open) t.active = false
        open.push({ browserPageId: id, url: args[3].replace(/^https:\/\/claude\.ai\/code\/artifact\/(.*)$/, 'https://claude.ai/artifact/L$1?sk=1'), active: true })
        return { browserPageId: id }
      }
      const page = args[args.indexOf('--page') + 1]
      if (!open.some((t) => t.browserPageId === page)) throw new CliError('cli_failed', `Browser page ${page} was not found in this worktree`)
      return { switched: 1 }
    }
  }
}
const LIST = 'list path:C:/dev/app'
const A = 'create https://claude.ai/code/artifact/a'
const X = 'create file:///C:/x.html'
const steps = (calls: { args: string[] }[]): string[] => calls.map((c) => c.args.slice(1, 4).filter((a) => !a.startsWith('--')).join(' '))

test('the next item joins the pane of the item opened before as a tab: no split between items', async () => {
  const tabs = fakeTabs([{ browserPageId: 'other', url: 'https://example.com/', active: true }]) // a page that is not ours is never an anchor
  const s = await setup({ runCli: tabs.runCli })
  const go = async (key: string): Promise<{ args: string[] }[]> => {
    s.cliCalls.length = 0
    await s.worker.request('artifacts.open', { key, mode: 'beside' })
    await sleep(5) // the background list after a create
    return s.cliCalls
  }
  let calls = await go('claude:a')
  assert.deepEqual(steps(calls), [LIST, A, LIST])
  assert.deepEqual(calls[1].args.slice(-3), ['--split', 'right', '--focus']) // first: beside the chat
  calls = await go('visual:c/x.html')
  assert.deepEqual(steps(calls).slice(0, 3), [LIST, 'switch p1', X])
  assert.ok(!calls[2].args.includes('--split'))
  // the artifact pane was closed: the next one splits from the chat again
  tabs.open.splice(1)
  calls = await go('claude:a')
  assert.deepEqual(steps(calls).slice(0, 3), [LIST, 'switch p1', A])
  assert.deepEqual(calls[2].args.slice(-3), ['--split', 'right', '--focus'])
  await s.worker.deactivate()
})

test('a second click goes back to the open tab: no new tab, also after the worker was restarted', async () => {
  const tabs = fakeTabs()
  const s = await setup({ runCli: tabs.runCli })
  const go = async (on: typeof s, key: string, mode: 'beside' | 'tab' = 'beside'): Promise<string[]> => {
    on.cliCalls.length = 0
    assert.deepEqual(await on.worker.request('artifacts.open', { key, mode }), { ok: true, where: 'orca' })
    await sleep(5)
    return steps(on.cliCalls)
  }
  await go(s, 'claude:a') // p1
  await go(s, 'visual:c/x.html') // p2
  assert.deepEqual(await go(s, 'claude:a'), [LIST, 'switch p1'])

  const again = await setup({ runCli: tabs.runCli, storage: { openTabs: s.host.data().storage.openTabs } })
  assert.deepEqual(await go(again, 'claude:a'), [LIST, 'switch p1'])
  await again.worker.deactivate()

  assert.deepEqual(await go(s, 'claude:a', 'tab'), [A, LIST], "'tab' (Alt+Enter) always opens a new one") // p3
  tabs.open[2].url = 'https://claude.ai/artifact/other' // the owner went on to another artifact in that tab
  assert.deepEqual((await go(s, 'claude:a')).slice(0, 3), [LIST, 'switch p3', A])
  await s.worker.deactivate()
})

test('a tab is not reused when it was closed, shows another page, or is older than the item', async () => {
  const tabs = fakeTabs()
  let fileAt = 0
  const s = await setup({ runCli: tabs.runCli, fileChangedAt: () => fileAt })
  s.fx.state.items[1].kind = 'visual'
  s.fx.state.items[1].filePath = 'C:/x.html'
  const go = async (key: string): Promise<string[]> => {
    s.cliCalls.length = 0
    await s.worker.request('artifacts.open', { key, mode: 'beside' })
    await sleep(5)
    return steps(s.cliCalls)
  }
  await go('claude:a') // p1
  await go('visual:c/x.html') // p2
  tabs.open[0].url = 'https://example.com/' // the owner browsed on in p1: that tab is left alone
  assert.deepEqual(await go('claude:a'), [LIST, 'switch p1', A, LIST]) // p3
  assert.ok(!s.cliCalls[2].args.includes('--split'))
  tabs.open.splice(2, 1) // p3 closed, p2 still open: join p2's pane
  assert.deepEqual(await go('claude:a'), [LIST, 'switch p3', 'switch p2', A, LIST]) // p4
  fileAt = Date.now() + 1000 // the chart was rewritten after p2 was opened
  assert.deepEqual(await go('visual:c/x.html'), [LIST, 'switch p4', X])
  s.fx.state.items[0].updatedAt = Date.now() + 1000 // the artifact was published again
  assert.ok((await go('claude:a')).includes(A))
  await s.worker.deactivate()
})

test('a page that never finishes loading is not opened again elsewhere; a create that made no tab is', async () => {
  const tabs = fakeTabs()
  let makesTab = true
  const external: string[] = []
  const s = await setup({
    external,
    runCli: async (args) => {
      if (args[1] !== 'create') return tabs.runCli(args)
      if (makesTab) await tabs.runCli(args)
      throw new CliError('cli_timeout', 'Orca CLI timed out after 15s')
    }
  })
  const claude = { key: 'claude:a', mode: 'beside' as const }
  assert.deepEqual(await s.worker.request('artifacts.open', claude), { ok: true, where: 'orca' })
  await sleep(5)
  s.cliCalls.length = 0
  assert.deepEqual(await s.worker.request('artifacts.open', claude), { ok: true, where: 'orca' })
  assert.deepEqual(steps(s.cliCalls), [LIST, 'switch p1'], 'the tab found that way is remembered')
  makesTab = false
  assert.deepEqual(await s.worker.request('artifacts.open', { key: 'visual:c/x.html', mode: 'beside' }), { ok: true, where: 'external' })
  assert.deepEqual(external, ['file:///C:/x.html'])
  await s.worker.deactivate()
})

test('a switch that fails is not tried again: the item opens in a new tab at once', async () => {
  const tabs = fakeTabs()
  let fails = 0
  const s = await setup({
    runCli: async (args) => {
      if (args[1] === 'switch' && fails-- > 0) throw new CliError('cli_failed', 'Could not reset stale helper session orca-tab-p1; retry after agent-browser exits')
      return tabs.runCli(args)
    }
  })
  const go = async (): Promise<string[]> => {
    s.cliCalls.length = 0
    assert.deepEqual(await s.worker.request('artifacts.open', { key: 'claude:a', mode: 'beside' }), { ok: true, where: 'orca' })
    await sleep(5)
    return steps(s.cliCalls)
  }
  await go() // p1
  fails = 1
  assert.deepEqual(await go(), [LIST, 'switch p1', A, LIST]) // p2
  assert.deepEqual(s.cliCalls[2].args.slice(-3), ['--split', 'right', '--focus'], 'Orca joins the artifact pane when there is one')
  assert.deepEqual(await go(), [LIST, 'switch p2'])
  await s.worker.deactivate()
})

/** `tab create` as Orca does it: the tab is there at once, the answer comes when the page has loaded. */
function slowPages(tabs: ReturnType<typeof fakeTabs>) {
  const loading: (() => void)[] = []
  return {
    finishAll: () => loading.splice(0).forEach((f) => f()),
    loading,
    runCli: async (args: string[]) => {
      if (args[0] === 'eval') return { result: 0 }
      const r = await tabs.runCli(args)
      if (args[1] === 'create') await new Promise<void>((res) => loading.push(res))
      return r
    }
  }
}

test('quick cli: open returns when the tab is there, not when its page has loaded; then the tab is made ready for commands', async () => {
  const pages = slowPages(fakeTabs())
  const s = await setup({ quick: true, runCli: pages.runCli })
  assert.deepEqual(await s.worker.request('artifacts.open', { key: 'claude:a', mode: 'beside' }), { ok: true, where: 'orca' })
  assert.equal(pages.loading.length, 1, 'still loading')
  assert.ok(!s.cliCalls.some((c) => c.args[0] === 'eval'))
  pages.finishAll()
  await waitFor(() => s.cliCalls.some((c) => c.args[0] === 'eval'))
  assert.deepEqual(s.cliCalls.find((c) => c.args[0] === 'eval')?.args, ['eval', '--page', 'p1', '--expression', '0'])
  s.cliCalls.length = 0
  await s.worker.request('artifacts.open', { key: 'claude:a', mode: 'beside' })
  assert.deepEqual(steps(s.cliCalls), [LIST, 'switch p1'], 'the id claude.ai sent it on to was learned')
  await s.worker.deactivate()
})

test('quick cli: two clicks in a row share one pane, and the second does not wait for the first page', async () => {
  const pages = slowPages(fakeTabs())
  const s = await setup({ quick: true, runCli: pages.runCli })
  const both = ['claude:a', 'visual:c/x.html'].map((key) => s.worker.request('artifacts.open', { key, mode: 'beside' }))
  assert.deepEqual(await Promise.all(both), [{ ok: true, where: 'orca' }, { ok: true, where: 'orca' }])
  assert.equal(pages.loading.length, 2)
  const creates = s.cliCalls.filter((c) => c.args[1] === 'create').map((c) => c.args)
  assert.deepEqual(creates.map((a) => a.includes('--split')), [true, false])
  assert.ok(!steps(s.cliCalls).includes('switch p1'), 'a switch to a loading tab would wait for its page')
  // back to the first one while it still loads: it is switched to, not opened again
  await s.worker.request('artifacts.open', { key: 'claude:a', mode: 'beside' })
  assert.equal(steps(s.cliCalls).at(-1), 'switch p1')
  // and the one in front is simply there
  const n = s.cliCalls.length
  await s.worker.request('artifacts.open', { key: 'visual:c/x.html', mode: 'beside' })
  assert.deepEqual(steps(s.cliCalls.slice(n)), [LIST])
  pages.finishAll()
  await s.worker.deactivate()
})

test('quick cli: a closed tab is seen in the list and not switched to', async () => {
  const tabs = fakeTabs()
  const s = await setup({ quick: true, runCli: async (args) => (args[0] === 'eval' ? {} : tabs.runCli(args)) })
  await s.worker.request('artifacts.open', { key: 'claude:a', mode: 'beside' })
  await sleep(5)
  tabs.open.length = 0
  s.cliCalls.length = 0
  await s.worker.request('artifacts.open', { key: 'claude:a', mode: 'beside' })
  assert.deepEqual(steps(s.cliCalls).slice(0, 2), [LIST, A])
  await s.worker.deactivate()
})

test('a switch that hangs is given up on, does not hold up the next click, and cannot cover the new tab later', async () => {
  const tabs = fakeTabs()
  let hang: Promise<void> | null = null
  const s = await setup({
    quick: true,
    config: { switchWaitMs: 40 },
    runCli: async (args) => {
      if (args[0] === 'eval') return {}
      if (args[1] === 'switch' && args[3] === 'p1' && hang) await hang
      return tabs.runCli(args)
    }
  })
  const go = (key: string) => s.worker.request('artifacts.open', { key, mode: 'beside' })
  await go('claude:a') // p1
  await sleep(5)
  let release!: () => void
  hang = new Promise((r) => (release = r))
  s.cliCalls.length = 0
  const t0 = Date.now()
  assert.deepEqual(await go('claude:a'), { ok: true, where: 'orca' }) // p2
  assert.ok(Date.now() - t0 < 1000)
  assert.deepEqual(steps(s.cliCalls).slice(0, 3), [LIST, 'switch p1', A])
  await sleep(5)
  s.cliCalls.length = 0
  release() // the old tab comes to the front after all
  await waitFor(() => steps(s.cliCalls).includes('switch p2'))
  await s.worker.deactivate()
})

test('hide and restore keep a reversible list in storage; list returns it and leaves items in place', async () => {
  const { worker, host } = await setup()
  assert.deepEqual(await worker.request('artifacts.hide', { key: 'claude:a', hidden: true }), { hidden: ['claude:a'] })
  assert.deepEqual(await worker.request('artifacts.hide', { key: 'visual:c/x.html', hidden: true }), { hidden: ['claude:a', 'visual:c/x.html'] })
  assert.deepEqual(host.data().storage.hidden, ['claude:a', 'visual:c/x.html'])
  const res = await worker.request('artifacts.list', { scope: 'all' })
  assert.deepEqual(res.hidden, ['claude:a', 'visual:c/x.html'])
  assert.equal(res.items.length, 2, 'hidden items are still listed; the panel leaves them out')
  assert.equal(res.sources.reduce((n, s) => n + s.count, 0), 0, 'source counts skip hidden items')
  assert.deepEqual(await worker.request('artifacts.hide', { key: 'claude:a', hidden: false }), { hidden: ['visual:c/x.html'] })
  // hiding twice keeps one entry
  await worker.request('artifacts.hide', { key: 'visual:c/x.html', hidden: true })
  assert.deepEqual(host.data().storage.hidden, ['visual:c/x.html'])
  await assert.rejects(worker.request('artifacts.hide', { key: '', hidden: true }), /invalid key/)
  await worker.deactivate()
})

test('rename stores an override, list shows it with the original kept; empty or same-as-original resets', async () => {
  const { worker, host } = await setup()
  assert.deepEqual(await worker.request('artifacts.rename', { key: 'claude:a', title: '  売上の図\n2026  ' }), { titles: { 'claude:a': '売上の図 2026' } })
  let res = await worker.request('artifacts.list', { scope: 'all' })
  const a = res.items.find((i) => i.key === 'claude:a')!
  assert.equal(a.title, '売上の図 2026')
  assert.equal(a.originalTitle, 'claude:a')
  assert.equal(res.items.find((i) => i.key === 'visual:c/x.html')!.originalTitle, undefined)
  // the original title is what rename compares against, not the override
  assert.deepEqual(await worker.request('artifacts.rename', { key: 'claude:a', title: 'claude:a' }), { titles: {} })
  await worker.request('artifacts.rename', { key: 'claude:a', title: 'x' })
  assert.deepEqual(await worker.request('artifacts.rename', { key: 'claude:a', title: '   ' }), { titles: {} })
  assert.deepEqual(host.data().storage.titles, {})
  res = await worker.request('artifacts.list', { scope: 'all' })
  assert.equal(res.items.find((i) => i.key === 'claude:a')!.title, 'claude:a')
  const long = await worker.request('artifacts.rename', { key: 'claude:a', title: 'あ'.repeat(500) })
  assert.equal(long.titles['claude:a'].length, 200)
  await worker.deactivate()
})

test('concurrent hide, rename and pin all persist', async () => {
  const { worker, host } = await setup()
  await Promise.all([
    worker.request('artifacts.hide', { key: 'claude:a', hidden: true }),
    worker.request('artifacts.rename', { key: 'claude:a', title: 'A' }),
    worker.request('artifacts.hide', { key: 'visual:c/x.html', hidden: true }),
    worker.request('artifacts.pin', { key: 'claude:a', pinned: true })
  ])
  assert.deepEqual(host.data().storage.hidden, ['claude:a', 'visual:c/x.html'])
  assert.deepEqual(host.data().storage.titles, { 'claude:a': 'A' })
  assert.deepEqual(host.data().storage.pins, ['claude:a'])
  await worker.deactivate()
})

const scratchVisual = (name: string, filePath: string): Item => ({
  key: `visual:abcdef12/${name}`, kind: 'visual', url: `file://${filePath}`, filePath,
  title: name, firstSeenAt: 1, updatedAt: 2, publishCount: 1, versions: [], sessionIds: [], lastCwd: ''
})

test('deleteFile: only a chat visual inside chat-scratch, then hidden; never a claude.ai artifact', async () => {
  const vis = scratchVisual('chart.html', '/scratch/abcdef12/chart.html')
  const outside = scratchVisual('evil.html', '/elsewhere/abcdef12/evil.html')
  const mismatch: Item = { ...vis, key: 'visual:abcdef12/other.html' }
  const trashed: string[] = []
  const { worker, host } = await setup({
    trashed,
    chatScratchDir: '/scratch',
    query: () => ({ items: [item('claude:a', 'https://claude.ai/code/artifact/a'), vis, outside, mismatch], sessions: {} })
  })
  const claude = await worker.request('artifacts.deleteFile', { key: 'claude:a' })
  assert.equal(claude.ok, false)
  assert.match(claude.reason ?? '', /チャットの図だけ/)
  assert.equal((await worker.request('artifacts.deleteFile', { key: outside.key })).ok, false)
  assert.equal((await worker.request('artifacts.deleteFile', { key: mismatch.key })).ok, false)
  assert.equal((await worker.request('artifacts.deleteFile', { key: 'visual:none/x.html' })).ok, false)
  assert.deepEqual(trashed, [])
  const r = await worker.request('artifacts.deleteFile', { key: vis.key })
  assert.deepEqual(r, { ok: true, recycled: true, hidden: [vis.key] })
  assert.deepEqual(trashed, ['/scratch/abcdef12/chart.html'])
  assert.deepEqual(host.data().storage.hidden, [vis.key])
  await worker.deactivate()
})

test('deleteFile: a failed move to the Recycle Bin is reported and nothing is hidden', async () => {
  const vis = scratchVisual('chart.html', '/scratch/abcdef12/chart.html')
  const { worker, host } = await setup({ trashFails: true, chatScratchDir: '/scratch', query: () => ({ items: [vis], sessions: {} }) })
  const r = await worker.request('artifacts.deleteFile', { key: vis.key })
  assert.equal(r.ok, false)
  assert.match(r.reason ?? '', /bin is full/)
  assert.equal(host.data().storage.hidden, undefined)
  await worker.deactivate()
})

test('setOpenUrl: list shows openUrl with url kept; open uses it in an Orca tab; empty resets; only http(s)', async () => {
  const { worker, host, cliCalls } = await setup()
  const W = 'https://routine-relay.example.workers.dev/'
  assert.deepEqual(await worker.request('artifacts.setOpenUrl', { key: 'claude:a', url: '  https://routine-relay.example.workers.dev  ' }), { openUrls: { 'claude:a': W } })
  let res = await worker.request('artifacts.list', { scope: 'all' })
  const a = res.items.find((i) => i.key === 'claude:a')!
  assert.equal(a.openUrl, W)
  assert.equal(a.url, 'https://claude.ai/code/artifact/a', 'the found address stays as url')
  assert.deepEqual(await worker.request('artifacts.open', { key: 'claude:a', mode: 'tab' }), { ok: true, where: 'orca' })
  assert.deepEqual(cliCalls[0].args, ['tab', 'create', '--url', W, '--worktree', 'path:C:/dev/app', '--focus'])
  // refused: not http(s), credentials, spaces
  await assert.rejects(worker.request('artifacts.setOpenUrl', { key: 'claude:a', url: 'javascript:alert(1)' }), /http/)
  await assert.rejects(worker.request('artifacts.setOpenUrl', { key: 'claude:a', url: 'file:///C:/x.html' }), /http/)
  await assert.rejects(worker.request('artifacts.setOpenUrl', { key: 'claude:a', url: 'https://u:p@x.dev/' }), /http/)
  assert.deepEqual(host.data().storage.openUrls, { 'claude:a': W }, 'a refused value leaves the stored one alone')
  // the found URL itself or empty goes back to the original
  assert.deepEqual(await worker.request('artifacts.setOpenUrl', { key: 'claude:a', url: 'https://claude.ai/code/artifact/a' }), { openUrls: {} })
  await worker.request('artifacts.setOpenUrl', { key: 'claude:a', url: W })
  assert.deepEqual(await worker.request('artifacts.setOpenUrl', { key: 'claude:a', url: '' }), { openUrls: {} })
  res = await worker.request('artifacts.list', { scope: 'all' })
  assert.equal(res.items.find((i) => i.key === 'claude:a')!.openUrl, undefined)
  await worker.request('artifacts.open', { key: 'claude:a', mode: 'tab' })
  assert.equal(cliCalls[cliCalls.length - 1].args[3], 'https://claude.ai/code/artifact/a')
  await worker.deactivate()
})

test('setOpenUrl: a hand-edited bad stored value is ignored by list and open', async () => {
  const { worker, host, cliCalls } = await setup()
  host.data().storage.openUrls = { 'claude:a': 'javascript:alert(1)' }
  const res = await worker.request('artifacts.list', { scope: 'all' })
  assert.equal(res.items.find((i) => i.key === 'claude:a')!.openUrl, undefined)
  await worker.request('artifacts.open', { key: 'claude:a', mode: 'tab' })
  assert.equal(cliCalls[0].args[3], 'https://claude.ai/code/artifact/a')
  await worker.deactivate()
})
