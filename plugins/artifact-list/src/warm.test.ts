import { test, assert } from 'orca/testing'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createWarmCli, warmLayout, type SpawnFn } from './warm.ts'

const CLI = 'C:\\orca\\resources\\bin\\orca.exe'

/** Runs the real waiting script in Node against a stand-in for Orca's CLI module. */
function setup(cliMain: string, opts: { idleMs?: number } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'warm-cli-'))
  fs.writeFileSync(path.join(dir, 'cli-main.js'), cliMain)
  const logs: string[] = []
  const spawned: { file: string; env: NodeJS.ProcessEnv; child: ReturnType<typeof spawn> }[] = []
  const spawnImpl: SpawnFn = (file, args, options) => {
    const child = spawn(process.execPath, [args[0], args[1], dir], options)
    spawned.push({ file, env: options.env as NodeJS.ProcessEnv, child })
    return child as unknown as ReturnType<SpawnFn>
  }
  const warm = createWarmCli({ platform: 'win32', exists: () => true, env: { ...process.env, NODE_OPTIONS: '--no-warnings' }, log: (m) => logs.push(m), spawnImpl, ...opts })
  return { warm, logs, spawned }
}

const isTimeout = (e: unknown): boolean => (e as { code?: string }).code === 'cli_timeout'

const ECHO = `exports.runCliMain = async (argv) => {
  if (argv[0] === 'never') return new Promise(() => {})
  if (argv[0] === 'die') process.exit(7)
  if (argv[0] === 'throw') throw new Error('boom')
  console.log('{"ok":true,')
  await new Promise((r) => setTimeout(r, argv[0] === 'slow' ? 80 : 1))
  console.log('"result":' + JSON.stringify(argv) + '}')
}`

test('warmLayout: only an installed Windows orca.exe with the CLI files where they are expected', () => {
  const files = ['C:\\orca\\Orca.exe', 'C:\\orca\\resources\\app.asar.unpacked\\out\\cli\\cli-main.js']
  assert.deepEqual(warmLayout(CLI, 'win32', (p) => files.includes(p)), { exe: files[0], cliDir: path.win32.dirname(files[1]) })
  assert.equal(warmLayout(CLI, 'win32', (p) => p === files[0]), null)
  assert.equal(warmLayout('/Applications/Orca.app/Contents/Resources/bin/orca', 'darwin', () => true), null)
  assert.equal(warmLayout('C:\\tools\\other.exe', 'win32', () => true), null)
})

test('one process answers many commands, and overlapping ones keep their output apart', async () => {
  const { warm, spawned } = setup(ECHO)
  assert.equal(await warm.ready(10), false)
  warm.start(CLI)
  warm.start(CLI)
  assert.equal(await warm.ready(10_000), true)
  const [a, b] = await Promise.all([warm.run(['slow', '図'], 5000), warm.run(['fast'], 5000)])
  assert.deepEqual(JSON.parse(a), { ok: true, result: ['slow', '図', '--json'] })
  assert.deepEqual(JSON.parse(b), { ok: true, result: ['fast', '--json'] })
  assert.match(await warm.run(['throw'], 5000), /"ok":false.*boom/)
  assert.equal(spawned.length, 1)
  assert.equal(spawned[0].file, 'C:\\orca\\Orca.exe')
  assert.equal(spawned[0].env.ELECTRON_RUN_AS_NODE, '1')
  assert.equal(spawned[0].env.NODE_OPTIONS, undefined)
  warm.stop()
  assert.equal(warm.isReady(), false)
})

test('a command that takes too long, or whose process ends, is reported as a timeout; the process is started again', async () => {
  const { warm, spawned } = setup(ECHO)
  warm.start(CLI)
  await warm.ready(10_000)
  await assert.rejects(warm.run(['never'], 30), isTimeout)
  assert.equal(warm.isReady(), true)
  await assert.rejects(warm.run(['die'], 5000), isTimeout)
  assert.equal(warm.isReady(), false)
  await assert.rejects(warm.run(['fast'], 5000), /not ready/)
  warm.start(CLI)
  assert.equal(await warm.ready(10_000), true)
  assert.equal(spawned.length, 2)
  warm.stop()
})

test('an Orca whose CLI files changed is given up on after two tries', async () => {
  const { warm, spawned, logs } = setup('exports.somethingElse = 1')
  for (let i = 0; i < 3; i++) {
    warm.start(CLI)
    assert.equal(await warm.ready(10_000), false)
  }
  assert.equal(spawned.length, 2)
  assert.match(logs[0], /did not start \(exit 3\); using orca\.exe/)
})

test('the process stops when unused, and ends by itself when the worker goes away', async () => {
  const idle = setup(ECHO, { idleMs: 60 })
  idle.warm.start(CLI)
  await new Promise((r) => idle.spawned[0].child.on('exit', r))
  assert.equal(idle.warm.isReady(), false)

  const left = setup(ECHO)
  left.warm.start(CLI)
  await left.warm.ready(10_000)
  const ended = new Promise((r) => left.spawned[0].child.on('exit', r))
  left.spawned[0].child.stdin!.end()
  assert.equal(await ended, 0)
})
