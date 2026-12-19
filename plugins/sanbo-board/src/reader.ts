// Runs `claude -p` with the claude-reader plugin beside this folder and turns its output into
// documents. Claude Code signs in and talks to claude.ai; this file never sees a token.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Documents } from './model'
import type { ProblemCode } from './protocol'

export const MARK = 'SANBO_BOARD_V1 '
const TIMEOUT_MS = 60_000

export class BoardError extends Error {
  constructor(
    readonly code: ProblemCode,
    detail: string
  ) {
    super(detail)
  }
}

/** A claude.ai artifact address, the only thing this plugin reads or opens. */
export function isBoardUrl(url: string): boolean {
  return /^https:\/\/claude\.ai\/(code\/)?artifact\/[A-Za-z0-9-]{8,64}$/.test(url)
}

export function claudeArgs(url: string, readerDir: string): string[] {
  return [
    '-p',
    `/sanbo-board-read ${url}`,
    '--plugin-dir',
    readerDir,
    '--output-format',
    'json',
    '--no-session-persistence',
    // Skips the person's own hooks and plugins: this run needs none of them.
    '--setting-sources=',
    '--tools',
    'Artifact',
    // The command is answered by the plugin, without a model. If the plugin ever fails to load,
    // Claude Code would send the text to a model; a name that does not exist makes that fail
    // at once instead of spending the person's usage.
    '--model',
    'sanbo-board-uses-no-model'
  ]
}

/** This process's environment without another Claude session's, plus the artifact tools, which
 *  `claude -p` leaves off by default. */
export function claudeEnv(env: Record<string, string | undefined>): Record<string, string | undefined> {
  const kept = Object.entries(env).filter(([k]) => !/^CLAUDE(CODE$|_CODE_)/i.test(k))
  return { ...Object.fromEntries(kept), CLAUDE_CODE_ARTIFACT: '1' }
}

export function findClaude(setting: string, env: Record<string, string | undefined>): string {
  if (setting) return setting
  const home = env.USERPROFILE ?? env.HOME ?? ''
  const usual = [join(home, '.local', 'bin', 'claude.exe'), join(home, '.local', 'bin', 'claude')]
  return usual.find((p) => existsSync(p)) ?? 'claude'
}

/** One page of db_list: a tag line, one JSON document per line, a closing tag line. */
function parsePage(page: string): [string, Record<string, unknown>][] {
  return page
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => {
      const doc = JSON.parse(line) as { id: string; data?: Record<string, unknown> }
      // A document too large to list comes without data; leaving it out would miscount.
      if (!doc.data) throw new BoardError('bad_output', `${doc.id} は大きすぎて読めませんでした`)
      return [doc.id, doc.data]
    })
}

export function parseOutput(stdout: string): Documents {
  let run: { result?: unknown }
  try {
    run = JSON.parse(stdout)
  } catch {
    throw new BoardError('bad_output', stdout.slice(0, 300) || '出力がありません')
  }
  const text = typeof run.result === 'string' ? run.result : ''
  const at = text.indexOf(MARK)
  if (at < 0) throw new BoardError('reader_missing', text.slice(0, 300))
  try {
    const answer = JSON.parse(text.slice(at + MARK.length)) as
      | { ok: true; pages: Record<string, string[]> }
      | { ok: false; code: 'no_server' | 'read_failed'; message: string }
    if (!answer.ok) throw new BoardError(answer.code, answer.message)
    return Object.fromEntries(
      Object.entries(answer.pages).map(([name, pages]) => [name, Object.fromEntries(pages.flatMap(parsePage))])
    )
  } catch (error) {
    throw error instanceof BoardError ? error : new BoardError('bad_output', String(error))
  }
}

export function readDocuments(options: {
  claude: string
  url: string
  readerDir: string
  cwd: string
  env: Record<string, string | undefined>
}): Promise<Documents> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      options.claude,
      claudeArgs(options.url, options.readerDir),
      {
        cwd: options.cwd,
        env: claudeEnv(options.env),
        timeout: TIMEOUT_MS,
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true
      },
      (error, stdout) => {
        if (error?.code === 'ENOENT') return reject(new BoardError('no_claude', options.claude))
        if (error?.killed) return reject(new BoardError('timeout', `${TIMEOUT_MS / 1000} 秒`))
        try {
          resolve(parseOutput(stdout))
        } catch (failure) {
          reject(failure)
        }
      }
    )
    // Without this, claude waits three seconds for piped input.
    child.stdin?.end()
  })
}
