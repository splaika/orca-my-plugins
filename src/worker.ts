// Reads the board when a panel asks and keeps the last good copy on this PC, outside the
// repository: %APPDATA%\sanbo-board\snapshot.json. It runs nothing on its own.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { OrcaWorkerApi } from 'orca/worker'
import { toSnapshot, type Documents } from './model'
import type { BoardAnswer, Snapshot } from './protocol'
import { BoardError, findClaude, isBoardUrl, readDocuments } from './reader'

/** What the worker touches outside itself; tests pass their own. */
export type Deps = {
  dataDir: string
  read(url: string, claudePath: string): Promise<Documents>
  now(): number
}

type Config = { boardUrl: string; claudePath: string; projectNames: Record<string, string> }
/** The url keeps one board's copy from showing as another's. Version 2 is the board's v2 data;
 *  a version 1 copy has another shape and is not shown. */
type Saved = { version: 2; url: string; snapshot: Snapshot }

function realDeps(): Deps {
  const { env } = process
  const dataDir = join(env.APPDATA ?? join(env.HOME ?? '', '.config'), 'sanbo-board')
  const readerDir = fileURLToPath(new URL('../claude-reader', import.meta.url))
  return {
    dataDir,
    read: (url, claudePath) =>
      readDocuments({ claude: findClaude(claudePath, env), url, readerDir, cwd: dataDir, env }),
    now: Date.now
  }
}

async function readJson(path: string): Promise<Record<string, unknown> | null> {
  try {
    // PowerShell writes a byte order mark that JSON.parse refuses.
    return JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
}

export function start(orca: OrcaWorkerApi, deps: Deps): void {
  const savedPath = join(deps.dataDir, 'snapshot.json')
  let problem: BoardAnswer['problem'] = null
  let inFlight: Promise<BoardAnswer> | null = null

  async function config(): Promise<Config> {
    const [settings, file] = await Promise.all([orca.settings.get(), readJson(join(deps.dataDir, 'config.json'))])
    const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
    return {
      boardUrl: text(settings.boardUrl) || text(file?.boardUrl),
      claudePath: text(settings.claudePath),
      projectNames: (file?.projectNames ?? {}) as Record<string, string>
    }
  }

  async function answer(url: string): Promise<BoardAnswer> {
    const saved = (await readJson(savedPath)) as Saved | null
    const usable = saved?.version === 2 && saved.url === url
    return { snapshot: usable ? saved.snapshot : null, boardUrl: isBoardUrl(url) ? url : null, problem }
  }

  async function save(saved: Saved): Promise<void> {
    await writeFile(`${savedPath}.tmp`, JSON.stringify(saved), 'utf8')
    await rename(`${savedPath}.tmp`, savedPath)
  }

  async function refresh(): Promise<BoardAnswer> {
    const { boardUrl, claudePath, projectNames } = await config()
    try {
      if (!boardUrl) throw new BoardError('no_url', '')
      if (!isBoardUrl(boardUrl)) throw new BoardError('bad_url', boardUrl)
      await mkdir(deps.dataDir, { recursive: true })
      const docs = await deps.read(boardUrl, claudePath)
      await save({ version: 2, url: boardUrl, snapshot: toSnapshot(docs, deps.now(), projectNames) })
      problem = null
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      problem = { code: error instanceof BoardError ? error.code : 'read_failed', detail }
      // The code only: a raw reason can quote the board.
      orca.log(`board read failed: ${problem.code}`)
    }
    return answer(boardUrl)
  }

  orca.panels.handle('board.get', async () => answer((await config()).boardUrl))
  // Two panels asking at once share one read.
  orca.panels.handle('board.refresh', () => {
    inFlight ??= refresh().finally(() => {
      inFlight = null
    })
    return inFlight
  })
}

export default function activate(orca: OrcaWorkerApi): void {
  start(orca, realDeps())
}
