// Keeps one Orca CLI process running so a command does not pay for starting one. Starting the CLI is
// nearly all of its cost on Windows (1.3 s or more; the command itself takes a few ms).
//
// The process is Orca's own program running Orca's own CLI files, the same ones `orca.exe` runs; it only
// takes its arguments from stdin instead of the command line. Where those files are is not documented by
// Orca, so anything unexpected (files moved, process does not start) means "not ready" and the caller
// runs `orca.exe` as before.
import { spawn } from 'node:child_process'
import path from 'node:path'
import { CliError } from './cli.ts'

/**
 * Runs inside the waiting process. One line in: {id, argv}. One line out: {id, out}, `out` being what
 * the command printed. Commands may overlap, so each one's output is kept apart by its async context.
 * Ends when stdin closes, so it never outlives the plugin's worker.
 */
const WAITER = `
const path = require('node:path')
const { AsyncLocalStorage } = require('node:async_hooks')
const { runCliMain } = require(path.join(process.argv[1], 'cli-main.js'))
if (typeof runCliMain !== 'function') process.exit(3)
const say = process.stdout.write.bind(process.stdout)
const current = new AsyncLocalStorage()
process.stdout.write = (chunk, enc, cb) => {
  const job = current.getStore()
  if (job) job.out += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
  const done = typeof enc === 'function' ? enc : cb
  if (done) process.nextTick(done)
  return true
}
let buffered = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (d) => {
  buffered += d
  for (let i; (i = buffered.indexOf('\\n')) >= 0; ) {
    const { id, argv } = JSON.parse(buffered.slice(0, i))
    buffered = buffered.slice(i + 1)
    const job = { out: '' }
    current
      .run(job, () => runCliMain(argv, process.cwd()))
      .catch((e) => { job.out = job.out || JSON.stringify({ ok: false, error: { message: String((e && e.message) || e) } }) })
      .then(() => say(JSON.stringify({ id, out: job.out }) + '\\n'))
  }
})
process.stdin.on('end', () => process.exit(0))
say('{"ready":true}\\n')
`

type Child = {
  stdin: { write(s: string): unknown; on(ev: 'error', cb: () => void): unknown }
  stdout: { setEncoding(e: 'utf8'): unknown; on(ev: 'data', cb: (s: string) => void): unknown }
  stderr: { resume(): unknown }
  on(ev: 'exit' | 'error', cb: (v: unknown) => void): unknown
  kill(): unknown
}
export type SpawnFn = (file: string, args: string[], options: Record<string, unknown>) => Child

export type WarmCli = {
  /** Starts the process when there is none, and puts off its idle stop. */
  start(cliPath: string): void
  /** Whether commands can go to it now, waiting up to `waitMs` while it is starting. */
  ready(waitMs: number): Promise<boolean>
  /** What `orca <args> --json` printed. Only while ready. */
  run(args: string[], timeoutMs: number): Promise<string>
  isReady(): boolean
  stop(): void
}

/** Orca's program and CLI folder for an installed Windows `orca.exe`; null where the layout is another one. */
export function warmLayout(cliPath: string, platform: string, exists: (p: string) => boolean): { exe: string; cliDir: string } | null {
  if (platform !== 'win32' || path.win32.basename(cliPath).toLowerCase() !== 'orca.exe') return null
  const resources = path.win32.dirname(path.win32.dirname(cliPath))
  const exe = path.win32.join(path.win32.dirname(resources), 'Orca.exe')
  const cliDir = path.win32.join(resources, 'app.asar.unpacked', 'out', 'cli')
  return exists(exe) && exists(path.win32.join(cliDir, 'cli-main.js')) ? { exe, cliDir } : null
}

/** Starts that failed in a row before giving up until the worker is started again. */
const MAX_FAILED_STARTS = 2
const START_LIMIT_MS = 20_000

export function createWarmCli(o: {
  platform: string
  exists(p: string): boolean
  env: NodeJS.ProcessEnv
  log(msg: string): void
  spawnImpl?: SpawnFn
  /** Stops the process when nothing used it for this long; it holds about 100 MB. */
  idleMs?: number
}): WarmCli {
  const spawnImpl = o.spawnImpl ?? (spawn as unknown as SpawnFn)
  const idleMs = o.idleMs ?? 10 * 60_000
  type Job = { resolve(out: string): void; reject(e: Error): void; timer: ReturnType<typeof setTimeout> }
  type Proc = { child: Child; ready: boolean; started: Promise<boolean>; jobs: Map<number, Job> }
  let proc: Proc | null = null
  let failedStarts = 0
  let lastId = 0
  let idle: ReturnType<typeof setTimeout> | undefined

  function end(p: Proc, why: string): void {
    if (proc === p) proc = null
    for (const j of p.jobs.values()) {
      clearTimeout(j.timer)
      // Same code as a timeout: the command may have done its work, only the answer is missing.
      j.reject(new CliError('cli_timeout', why))
    }
    p.jobs.clear()
  }

  function stop(): void {
    clearTimeout(idle)
    const p = proc
    if (!p) return
    end(p, 'The waiting Orca CLI was stopped')
    try {
      p.child.kill()
    } catch {
      // already gone
    }
  }

  function touch(): void {
    clearTimeout(idle)
    idle = setTimeout(() => (proc && proc.jobs.size > 0 ? touch() : stop()), idleMs)
    idle.unref?.()
  }

  return {
    stop,
    isReady: () => proc?.ready === true,
    start(cliPath) {
      if (proc) return touch()
      if (failedStarts >= MAX_FAILED_STARTS) return
      const at = warmLayout(cliPath, o.platform, o.exists)
      if (!at) return
      const env: NodeJS.ProcessEnv = { ...o.env, ELECTRON_RUN_AS_NODE: '1' }
      delete env.NODE_OPTIONS // as orca.exe does
      let child: Child
      try {
        child = spawnImpl(at.exe, ['-e', WAITER, at.cliDir], { env, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] })
      } catch (e) {
        failedStarts++
        o.log(`waiting cli did not start: ${e instanceof Error ? e.message : String(e)}`)
        return
      }
      let started!: (ok: boolean) => void
      const p: Proc = { child, ready: false, started: new Promise((r) => (started = r)), jobs: new Map() }
      proc = p
      const gone = (v: unknown): void => {
        if (!p.ready && proc === p) {
          failedStarts++
          o.log(`waiting cli did not start (${v instanceof Error ? v.message : `exit ${String(v)}`}); using orca.exe`)
        }
        started(false)
        end(p, 'The waiting Orca CLI ended')
      }
      child.on('error', gone)
      child.on('exit', gone)
      const deadline = setTimeout(() => {
        if (p.ready || proc !== p) return
        gone(new Error('no answer'))
        child.kill()
      }, START_LIMIT_MS)
      deadline.unref?.()
      child.stdin.on('error', () => {}) // a broken pipe is followed by 'exit'
      child.stderr.resume()
      let buffered = ''
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (d) => {
        buffered += d
        for (let i: number; (i = buffered.indexOf('\n')) >= 0; ) {
          const line = buffered.slice(0, i)
          buffered = buffered.slice(i + 1)
          let m: { ready?: boolean; id?: number; out?: string }
          try {
            m = JSON.parse(line)
          } catch {
            continue
          }
          if (m.ready) {
            p.ready = true
            failedStarts = 0
            started(true)
            continue
          }
          const job = p.jobs.get(m.id as number)
          if (!job) continue // answered after its timeout
          p.jobs.delete(m.id as number)
          clearTimeout(job.timer)
          job.resolve(String(m.out ?? ''))
        }
      })
      touch()
    },
    async ready(waitMs) {
      const p = proc
      if (!p) return false
      if (p.ready) return true
      let timer: ReturnType<typeof setTimeout> | undefined
      const late = new Promise<boolean>((r) => (timer = setTimeout(() => r(false), waitMs)))
      const ok = await Promise.race([p.started, late])
      clearTimeout(timer)
      return ok && proc === p
    },
    run(args, timeoutMs) {
      const p = proc
      if (!p?.ready) return Promise.reject(new CliError('cli_failed', 'The waiting Orca CLI is not ready'))
      touch()
      const id = ++lastId
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          p.jobs.delete(id)
          reject(new CliError('cli_timeout', `Orca CLI timed out after ${Math.round(timeoutMs / 1000)}s`))
        }, timeoutMs)
        p.jobs.set(id, { resolve, reject, timer })
        p.child.stdin.write(JSON.stringify({ id, argv: [...args, '--json'] }) + '\n')
      })
    }
  }
}
