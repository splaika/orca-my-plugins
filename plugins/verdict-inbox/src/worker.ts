// The plugin's worker. It appends each URL as one JSON line to %APPDATA%\verdict-inbox\queue.jsonl;
// Curator's automation reads that file every 5 minutes in one fixed chat, judges the URLs there
// and moves the lines to done.jsonl.
import { execFile } from 'node:child_process'
import { appendFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { addText, DEFAULT_CHAT_ID, openChat, stateOf, type InboxStore, type OrcaRunner, type QueueWriter } from './inbox'
import type { SentEntry } from './protocol'

const HISTORY_KEY = 'history'
const CHAT_SETTING = 'chatId'

/** %APPDATA%\verdict-inbox, where Curator's automation looks. */
export function queueDir(): string {
  const base = process.env.APPDATA || join(process.env.USERPROFILE || '.', 'AppData', 'Roaming')
  return join(base, 'verdict-inbox')
}

export function fileQueue(dir = queueDir()): QueueWriter {
  return async (line) => {
    await mkdir(dir, { recursive: true })
    await appendFile(join(dir, 'queue.jsonl'), `${line}\n`, 'utf8')
  }
}

/** The CLI Orca installs beside itself; `orca` on PATH otherwise. Only opens the chat. */
function orcaExecutable(): string {
  const candidates = [
    process.env.ORCA_CLI_COMMAND,
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs', 'orca', 'resources', 'bin', 'orca.exe')
  ]
  for (const c of candidates) if (c && existsSync(c)) return c
  return 'orca'
}

export function cliRunner(executable = orcaExecutable()): OrcaRunner {
  return (args) =>
    new Promise((resolve, reject) => {
      execFile(executable, args, { timeout: 30_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (error, stdout) => {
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
      })
    })
}

function isEntry(v: unknown): v is SentEntry {
  const o = v as SentEntry
  return !!o && typeof o.url === 'string' && typeof o.sentAt === 'number'
}

export function pluginStore(orca: OrcaWorkerApi): InboxStore {
  return {
    async getChatId() {
      const v = await orca.settings.get(CHAT_SETTING)
      return typeof v === 'string' && v.trim() ? v.trim() : DEFAULT_CHAT_ID
    },
    async getHistory() {
      const v = await orca.storage.get(HISTORY_KEY)
      return Array.isArray(v) ? (v as unknown[]).filter(isEntry) : []
    },
    async setHistory(entries) {
      await orca.storage.set(HISTORY_KEY, entries)
    }
  }
}

export default function activate(
  orca: OrcaWorkerApi,
  write: QueueWriter = fileQueue(),
  run: OrcaRunner = cliRunner()
): void {
  const store = pluginStore(orca)
  const tell = async () => orca.panels.post('inbox.changed', await stateOf(store))

  // One add at a time, so two quick pastes cannot race on the history or the file.
  let queue: Promise<unknown> = Promise.resolve()

  orca.panels.handle('inbox.state', () => stateOf(store))
  orca.panels.handle('inbox.send', ({ text }) => {
    const job = queue.then(() => addText(write, store, text))
    queue = job.catch(() => undefined)
    return job.then(async (r) => {
      if (r.sent.length) await tell()
      return r
    })
  })
  orca.panels.handle('inbox.openChat', async () => openChat(run, await store.getChatId()))

  orca.settings.onDidChange(({ key }) => {
    if (key === CHAT_SETTING) void tell()
  })
}
