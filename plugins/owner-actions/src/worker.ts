// The plugin's worker. Orca has no host method for bot items, so the worker runs the orca CLI
// (the same one agents use) and hands the panel plain JSON.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { collectActions, openChat, statusFor, type OrcaRunner } from './collect'
import type { ActionsAnswer } from './protocol'

/** The CLI Orca installs beside itself; `orca` on PATH otherwise. */
function orcaExecutable(): string {
  const candidates = [
    process.env.ORCA_CLI,
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs', 'orca', 'resources', 'bin', 'orca.exe')
  ]
  for (const c of candidates) if (c && existsSync(c)) return c
  return 'orca'
}

export function cliRunner(executable = orcaExecutable()): OrcaRunner {
  return (args) =>
    new Promise((resolve, reject) => {
      execFile(
        executable,
        args,
        { timeout: 30_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
        (error, stdout) => {
          // With --json the CLI prints its error as JSON too, even on a non-zero exit.
          const text = String(stdout ?? '').trim()
          if (text) {
            try {
              resolve(JSON.parse(text))
              return
            } catch {
              // fall through to the process error
            }
          }
          reject(error ?? new Error('orca から応答がありません'))
        }
      )
    })
}

export const PLUGIN_KEY = 'local.owner-actions'
export const STATUS_ID = 'owner-actions-count'
export const OPEN_COMMAND = 'owner-actions.open'
const POLL_MS = 60_000

let timer: ReturnType<typeof setInterval> | null = null

export default function activate(orca: OrcaWorkerApi): void {
  const run = cliRunner()

  const show = (answer: ActionsAnswer | null, error?: string) =>
    orca.host
      .call('statusBar.update', { id: STATUS_ID, visible: true, ...statusFor(answer, error) })
      .catch((e: unknown) => orca.log(`statusBar.update failed: ${String(e)}`))

  // One read at a time: a poll that lands while another runs shares its answer.
  let inFlight: Promise<ActionsAnswer> | null = null
  const read = (): Promise<ActionsAnswer> => {
    if (!inFlight) {
      inFlight = collectActions(run).finally(() => {
        inFlight = null
      })
      inFlight.then(
        (a) => show(a),
        (e: unknown) => show(null, e instanceof Error ? e.message : String(e))
      )
    }
    return inFlight
  }

  // The panel's refresh reads through the same path, so the bar follows it.
  orca.panels.handle('actions.list', () => read())
  orca.panels.handle('actions.openChat', ({ bot, chatId }) => openChat(run, bot, chatId))

  orca.commands.register(OPEN_COMMAND, async () => {
    void read().catch(() => undefined)
    const r = await run(['plugin', 'open', PLUGIN_KEY, '--panel', 'owner-actions', '--json']).catch(
      (e: unknown) => ({ ok: false, error: { message: e instanceof Error ? e.message : String(e) } })
    )
    const a = r as { ok?: boolean; error?: { message?: string } }
    return a.ok === false ? `一覧を開けませんでした：${a.error?.message ?? ''}` : undefined
  })

  void read().catch(() => undefined)
  if (timer) clearInterval(timer)
  timer = setInterval(() => void read().catch(() => undefined), POLL_MS)
}

export function deactivate(): void {
  if (timer) clearInterval(timer)
  timer = null
}
