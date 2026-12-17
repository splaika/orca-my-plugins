import type { OrcaWorkerApi } from 'orca/worker'
import type { DeleteFileResult, Item, ListContext, ListResponse, OpenMode, OpenResult, Scope, SessionRef, SourceCount, ThumbResult } from './types.ts'
import { createSourceResolver, type KnownWorkspace, type SourceResolver } from './sources.ts'
import { chatScratchDir, findOrphanVisuals } from './orphans.ts'
import { resolveScope } from './scope.ts'
import { applyOpenUrls, applyTitles, asKeys, asOpenUrls, asTitles, cleanOpenUrl, setHidden, setOpenUrl, setTitle } from './marks.ts'
import { assertPlainFile, defaultTrasher, deletableFile, type Trasher } from './trash.ts'
import { execFile } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { CliError, childEnv, createCliRunner, defaultFinderEnv, evalArgs, extractPageId, readAnswer, resolveCli, tabCreateArgs, tabFocusArgs, tabListArgs } from './cli.ts'
import { createWarmCli } from './warm.ts'
import { addTab, asOpenTabs, latestTab, learnLanded, newTabOf, reusableTab, stillShows, type OpenTab } from './tabs.ts'
import { createThumbManager, type CaptureIo, type ProcDeps, type ThumbManager } from './thumbs.ts'
import { cacheFilePath, defaultPathsEnv, findBrowser, projectsDirsReport, thumbsDir, type PathsEnv, type ProjectsDirsReport } from './paths.ts'

export type IndexerLike = {
  load(): Promise<void>
  scan(
    roots: string[] | null,
    signal?: AbortSignal
  ): Promise<{ changed: boolean; filesRead: number; failed?: number; cacheWriteError?: string }>
  /** `roots` null = everything (scope "all"). */
  query(roots: string[] | null): { items: Item[]; sessions: Record<string, SessionRef> }
  clear(): Promise<void>
  readonly rev: number
  readonly lastIndexedAt: number | null
}

export type IndexerOpts = { cacheFile: string; projectsDirs: string[]; log: (msg: string) => void }

export type WorkerSettings = { cliPath: string; claudeDirs: string; visualPreviews: boolean; browserPath: string }

export type WorkerDeps = {
  createIndexer(opts: IndexerOpts, settings: WorkerSettings): IndexerLike
  /** Runs `orca <args> --json`; rejects with CliError('cli_not_found') when the CLI is missing. */
  runCli(args: string[], timeoutMs: number, cliPathSetting?: string): Promise<unknown>
  killCli(): void
  /**
   * Gets a waiting CLI process ready (see warm.ts) and says whether commands are quick now, waiting up
   * to `waitMs` for it. Absent or false = every `runCli` starts a process, 1.5 s or more on Windows.
   */
  warmCli?(waitMs: number, cliPathSetting?: string): Promise<boolean>
  config?: Partial<typeof DEFAULTS>
  /** Where Claude's folders and the cache live; defaults to the real machine. */
  pathsEnv?: PathsEnv
  /** Test seams for thumbnail capture (process spawning, file reads, sleeping). */
  thumbIo?: { io?: CaptureIo; proc?: ProcDeps }
  /** Overrides where thumbnails are stored (tests). */
  thumbsDir?: string
  /** Test seam for "is the visual's file still there". */
  fileExists?(p: string): boolean
  /** Test seam for when the visual's file last changed (epoch ms; null = unknown). */
  fileChangedAt?(p: string): number | null
  /** Overrides Orca's chat scratch folder (tests). */
  chatScratchDir?: string
  /** Opens a URL in the default browser (used when Orca has no place to show the tab). */
  openExternal?(url: string): Promise<void>
  /** Moves one file to the Recycle Bin (or deletes it); defaults to the real one. */
  trashFile?: Trasher
  /** Test seam for "is this a plain file" before deleting. */
  checkFile?(p: string): Promise<void>
}

const snippet = (v: unknown): string => {
  let t: string
  try {
    t = JSON.stringify(v) ?? String(v)
  } catch {
    t = String(v)
  }
  return t.length > 160 ? `${t.slice(0, 160)}...` : t
}

const DEFAULTS = {
  throttleMs: 1000,
  staleMs: 30_000,
  debounceMs: 3000,
  loadWaitMs: 5000,
  openTimeoutMs: 15_000,
  /** How long an open waits for the waiting CLI while it is starting: less than two cold CLI runs. */
  warmWaitMs: 3000,
  /** How long to wait for `tab switch` before opening a new tab instead (quick / cold CLI). */
  switchWaitMs: 1500,
  coldSwitchWaitMs: 6000,
  /** How long an open waits for the one before it to have its tab in place. */
  turnWaitMs: 3000,
  /** A tab opened this recently and still loading is taken to be in front: the next one just joins it. */
  justOpenedMs: 10_000,
  /** When to run the first command on a new tab after it has loaded (pages are busy right after). */
  primeDelayMs: 2000,
  /** How often to look whether a new tab is there (quick CLI only: a look takes a few ms). */
  tabPollMs: 40,
  rootsTtlMs: 30 * 60_000,
  workspacesTtlMs: 30_000
}
const MAX_PINS = 500
const OPEN_URL = /^(https:\/\/claude\.ai\/(code\/)?artifact\/|file:\/\/\/)/
const CLI_HINT = 'Orca の CLI が見つかりません。プラグイン設定の「Orca CLI の場所」に orca.exe の場所を入れてください。'
const ALL_KEY = '*'
/** Source name of chat visuals with no Claude transcript. */
const ORPHAN_SOURCE = '会話の記録なし'
const SCOPES: Scope[] = ['all', 'repo', 'worktree']

const rootKey = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
/** `p`, or 'late' when it takes longer than `ms`. */
async function within<T>(p: Promise<T>, ms: number): Promise<T | 'late'> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([p, new Promise<'late'>((res) => (timer = setTimeout(() => res('late'), ms)))])
  } finally {
    clearTimeout(timer)
  }
}
const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const invalid = (message: string): Error => Object.assign(new Error(message), { code: 'invalid_params' })

const emptyContext: ListContext = { worktreePath: null, worktreeName: null, repoName: null, worktrees: [] }

export function createWorker(deps: WorkerDeps): {
  activate(orca: OrcaWorkerApi): Promise<void>
  deactivate(): Promise<void>
} {
  const cfg = { ...DEFAULTS, ...deps.config }
  let orca: OrcaWorkerApi
  let settings: WorkerSettings = { cliPath: '', claudeDirs: '', visualPreviews: false, browserPath: '' }
  let sources: SourceResolver | null = null
  let workspacesCache: { at: number; rows: KnownWorkspace[] } | null = null
  /** When scope "all" was last asked for; while recent, scans cover every project folder. */
  let allWantedAt = 0
  /**
   * Browser tabs this plugin opened, oldest first (null = not read from storage yet). A second click on
   * an item goes back to its tab, and later items join the pane of the last one. Kept in storage because
   * Orca stops an idle worker after a few minutes.
   */
  let openTabs: OpenTab[] | null = null
  /** Set when this Orca's `tab create` has no --focus: the tab is then shown with `tab switch`. */
  let createCannotFocus = false
  /** Settles when the latest open has its tab in place; the next open waits for that. */
  let placing: Promise<void> = Promise.resolve()
  let openCount = 0
  /** Tabs whose first page is still loading -> when they were opened. Orca runs a tab's commands one after
   *  another, the load included, so a switch to one of these answers only after the load. */
  const loadingTabs = new Map<string, number>()
  /** Chat visuals no transcript points to; refreshed after each full ("all") scan. */
  let orphans: Item[] = []
  let orphansDone = false
  let thumbs: ThumbManager | null = null
  let indexer: IndexerLike
  let loadPromise: Promise<void> = Promise.resolve()
  let scan: AbortController | null = null
  let scanError: string | null = null
  let thumbClearFailed = false
  let builtDirsKey = ''
  /** Storage writes (pins, hidden, titles) run one at a time so two quick changes never lose one. */
  let pinChain: Promise<unknown> = Promise.resolve()
  let lastPostAt = 0
  let trailing: ReturnType<typeof setTimeout> | null = null
  let debounce: ReturnType<typeof setTimeout> | null = null
  let disposed = false
  const scannedAt = new Map<string, number>()
  /** Roots requested recently, key -> {path, at}. */
  const known = new Map<string, { path: string; at: number }>()
  const disposables: { dispose(): void }[] = []

  const host = () => orca.host as unknown as Parameters<typeof resolveScope>[0]

  const isOff = (v: unknown): boolean => v === false || (typeof v === 'string' && /^(false|off|no|0)$/i.test(v.trim()))
  function readSettings(raw: Record<string, unknown> | undefined): WorkerSettings {
    return {
      cliPath: String(raw?.cliPath ?? ''),
      claudeDirs: String(raw?.claudeDirs ?? ''),
      // Off unless turned on: headless captures are slow on Windows.
      visualPreviews: raw?.visualPreviews === undefined || raw?.visualPreviews === null ? false : !isOff(raw.visualPreviews),
      browserPath: String(raw?.browserPath ?? '')
    }
  }

  const pathsEnv = (): PathsEnv => deps.pathsEnv ?? defaultPathsEnv()
  const dirsReport = (): ProjectsDirsReport => projectsDirsReport(settings.claudeDirs, pathsEnv(), (m) => orca.log(m))

  function buildIndexer(report: ProjectsDirsReport = dirsReport()): void {
    scanError = null
    builtDirsKey = report.dirs.join('\n')
    orca.log(`indexer: ${report.dirs.length} projects dir(s)`)
    indexer = deps.createIndexer(
      { cacheFile: cacheFilePath(pathsEnv()), projectsDirs: report.dirs, log: (m) => orca.log(m) },
      settings
    )
    loadPromise = indexer.load().catch((e) => orca.log(`indexer load failed: ${errMsg(e)}`))
  }

  function doPost(): void {
    lastPostAt = Date.now()
    try {
      orca.panels.post('artifacts.changed', { rev: indexer.rev, indexing: scan !== null })
    } catch (e) {
      orca.log(`panels.post failed: ${errMsg(e)}`)
    }
  }

  /** At most one post per throttle window; a late one is coalesced into a trailing post. */
  function postChanged(): void {
    if (disposed) return
    const wait = lastPostAt + cfg.throttleMs - Date.now()
    if (wait <= 0) doPost()
    else if (!trailing) {
      trailing = setTimeout(() => {
        trailing = null
        if (!disposed) doPost()
      }, wait)
    }
  }

  function remember(roots: string[]): void {
    const now = Date.now()
    for (const r of roots) known.set(rootKey(r), { path: r, at: now })
    for (const [k, v] of known) if (now - v.at > cfg.rootsTtlMs) known.delete(k)
    while (known.size > 50) known.delete(known.keys().next().value as string)
  }

  const scanRoots = (): string[] => [...known.values()].map((v) => v.path)
  const wantsAll = (): boolean => allWantedAt > 0 && Date.now() - allWantedAt <= cfg.rootsTtlMs
  /** What the next scan covers: null = every project folder. */
  const scanTarget = (): string[] | null => (wantsAll() ? null : scanRoots())
  const targetKeys = (t: string[] | null): string[] => (t === null ? [ALL_KEY] : t)

  function needsScan(roots: string[]): boolean {
    const now = Date.now()
    return roots.some((r) => {
      const at = scannedAt.get(rootKey(r))
      return at === undefined || now - at > cfg.staleMs
    })
  }

  /** Starts a background scan unless one is running. Never awaited by request handlers. */
  function startScan(): boolean {
    if (scan || disposed) return false
    const roots = scanTarget()
    if (roots !== null && roots.length === 0) return false
    const report = dirsReport()
    if (report.dirs.join('\n') !== builtDirsKey) buildIndexer(report)
    const mine = new AbortController()
    scan = mine
    doPost()
    void (async () => {
      try {
        await loadPromise
        const r = await indexer.scan(roots, mine.signal)
        if (mine.signal.aborted) return
        const parts: string[] = []
        if (r.failed && r.failed > 0) parts.push(`会話の記録 ${r.failed} 件を読めませんでした（orca plugin logs で確認できます）`)
        if (r.cacheWriteError) {
          orca.log(`index cache write failed: ${r.cacheWriteError}`)
          parts.push('一覧の控えを保存できませんでした')
        }
        if (thumbClearFailed) parts.push('プレビューの控えを消せませんでした')
        scanError = parts.length > 0 ? parts.join('。') : null
        orca.log(`scan done: ${roots === null ? 'all' : `${roots.length} root(s)`}, ${r.filesRead} file(s) read, changed=${r.changed}, failed=${r.failed ?? 0}`)
        if (roots === null && !mine.signal.aborted) await refreshOrphans()
      } catch (e) {
        if (!mine.signal.aborted) {
          scanError = `一覧の読み込みに失敗しました: ${errMsg(e)}`
          orca.log(scanError)
        }
      } finally {
        if (scan === mine) {
          scan = null
          const now = Date.now()
          for (const r of targetKeys(roots)) scannedAt.set(rootKey(r), now)
          if (!mine.signal.aborted && !disposed) {
            postChanged()
            // A root (or "all") that arrived while this scan ran has not been scanned yet.
            if (targetKeys(scanTarget()).some((r) => !scannedAt.has(rootKey(r)))) startScan()
          }
        }
      }
    })()
    return true
  }

  /** Reads pins; rethrows so a write based on it can never clobber stored pins. */
  async function readPinsStrict(): Promise<string[]> {
    const v = await orca.storage.get('pins')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  }

  async function readPinsLenient(): Promise<{ pins: string[]; failed: boolean }> {
    try {
      return { pins: await readPinsStrict(), failed: false }
    } catch (e) {
      orca.log(`pins read failed: ${errMsg(e)}`)
      return { pins: [], failed: true }
    }
  }

  async function readMarks(): Promise<{ hidden: string[]; titles: Record<string, string>; openUrls: Record<string, string>; failed: boolean }> {
    try {
      const [h, t, u] = await Promise.all([orca.storage.get('hidden'), orca.storage.get('titles'), orca.storage.get('openUrls')])
      return { hidden: asKeys(h), titles: asTitles(t), openUrls: asOpenUrls(u), failed: false }
    } catch (e) {
      orca.log(`hidden/titles/openUrls read failed: ${errMsg(e)}`)
      return { hidden: [], titles: {}, openUrls: {}, failed: true }
    }
  }

  /** Runs storage writes one after another; a failed one does not block the next. */
  function serial<T>(run: () => Promise<T>): Promise<T> {
    const result = pinChain.then(run)
    pinChain = result.catch(() => {})
    return result
  }

  const scratchDir = (): string => deps.chatScratchDir ?? chatScratchDir(pathsEnv().home, pathsEnv().platform, pathsEnv().env)

  async function waitLoaded(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([loadPromise, new Promise<void>((res) => (timer = setTimeout(res, cfg.loadWaitMs)))])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  async function refreshOrphans(): Promise<void> {
    try {
      const known = new Set(indexer.query(null).items.map((i) => i.key))
      orphans = await findOrphanVisuals(scratchDir(), known, (m) => orca.log(m))
      orphansDone = true
    } catch (e) {
      orca.log(`orphan visuals failed: ${errMsg(e)}`)
    }
  }

  /** Index items plus orphan chat visuals, newest first. */
  function allItems(): { items: Item[]; sessions: Record<string, SessionRef> } {
    const q = indexer.query(null)
    if (orphans.length === 0) return q
    const keys = new Set(q.items.map((i) => i.key))
    const items = [...q.items, ...orphans.filter((o) => !keys.has(o.key))].sort((a, b) => b.updatedAt - a.updatedAt)
    return { items, sessions: q.sessions }
  }

  /** Local workspaces Orca knows, to name non-Bot folders. Cached briefly; empty on failure. */
  async function knownWorkspaces(): Promise<KnownWorkspace[]> {
    const now = Date.now()
    if (workspacesCache && now - workspacesCache.at < cfg.workspacesTtlMs) return workspacesCache.rows
    let rows: KnownWorkspace[] = []
    try {
      const listed = (await host().call('workspace.list')) as {
        workspaces?: { path?: string; name?: string; branch?: string | null; hostId?: string | null }[]
      } | null
      rows = (listed?.workspaces ?? [])
        .filter((r) => (r.hostId == null || r.hostId === 'local') && typeof r.path === 'string' && r.path)
        .map((r) => {
          // A worktree named after its branch ("main") says nothing; the folder name does.
          const name = String(r.name ?? '')
          const branch = String(r.branch ?? '').replace(/^refs\/heads\//, '')
          return { path: r.path as string, name: name && name !== branch ? name : '' }
        })
    } catch (e) {
      orca.log(`workspace.list failed: ${errMsg(e)}`)
    }
    workspacesCache = { at: now, rows }
    return rows
  }

  function withSources(items: Item[], rows: KnownWorkspace[], hidden: Set<string>): { items: Item[]; sources: SourceCount[] } {
    const counts = new Map<string, SourceCount>()
    const out = items.map((i) => {
      const r = i.orphan ? { kind: 'project' as const, name: ORPHAN_SOURCE } : sources!.resolve(i.lastCwd, rows)
      const src = { kind: r.kind, name: r.name }
      const k = `${r.kind}\u0000${r.name}`
      if (hidden.has(i.key)) return { ...i, source: src }
      const c = counts.get(k)
      if (c) c.count++
      else counts.set(k, { ...src, count: 1 })
      return { ...i, source: src }
    })
    const list = [...counts.values()].sort((a, b) =>
      a.kind === b.kind ? b.count - a.count || a.name.localeCompare(b.name) : a.kind === 'bot' ? -1 : 1
    )
    return { items: out, sources: list }
  }

  /** Focused workspace for 'repo'/'worktree', or best effort for 'all' (no error when none is focused). */
  async function scopeContext(scope: Scope): Promise<{ context: ListContext; roots: string[]; error?: string }> {
    try {
      const r = await resolveScope(host(), scope === 'all' ? 'repo' : scope, (m) => orca.log(m))
      const error = scope !== 'all' && r.error ? 'フォーカス中のワークスペースを見つけられませんでした' : undefined
      return { context: r.context, roots: r.roots, ...(error ? { error } : {}) }
    } catch (e) {
      const msg = errMsg(e)
      if (scope === 'all') return { context: emptyContext, roots: [] }
      return { context: emptyContext, roots: [], error: /No workspace focused/.test(msg) ? 'ワークスペースが選ばれていません' : msg }
    }
  }

  async function list(scope: Scope = 'all'): Promise<ListResponse> {
    if (!SCOPES.includes(scope)) throw invalid('scope must be "all", "repo" or "worktree"')
    const { pins, failed: pinsFailed } = await readPinsLenient()
    const marks = await readMarks()
    const sc = await scopeContext(scope)
    const context = sc.context
    let error = sc.error
    const roots: string[] | null = scope === 'all' ? null : sc.roots
    await waitLoaded()
    const report = dirsReport()
    const dirsError =
      report.dirs.length === 0
        ? `Claude の projects フォルダが見つかりません（探した場所: ${report.looked.join(', ') || 'なし'}）。${
            report.missingConfigured.length > 0 ? `設定のフォルダがありません: ${report.missingConfigured.join(', ')}。` : ''
          }設定の「Claude の設定フォルダ」を確かめてください。`
        : undefined
    if (roots === null) {
      allWantedAt = Date.now()
      if (!scan && needsScan([ALL_KEY])) startScan()
    } else if (roots.length > 0) {
      remember(roots)
      if (!scan && needsScan(roots)) startScan()
    }
    let items: Item[] = []
    let sessions: Record<string, SessionRef> = {}
    let srcs: SourceCount[] = []
    if (roots === null || roots.length > 0) {
      try {
        if (roots === null && !orphansDone && !scan) await refreshOrphans()
        ;({ items, sessions } = roots === null ? allItems() : indexer.query(roots))
        ;({ items, sources: srcs } = withSources(applyOpenUrls(applyTitles(items, marks.titles), marks.openUrls), await knownWorkspaces(), new Set(marks.hidden)))
      } catch (e) {
        error = `一覧を作れませんでした: ${errMsg(e)}`
        orca.log(error)
      }
    }
    if (items.length > 0 && thumbs) {
      try {
        items = await thumbs.fill(items)
      } catch (e) {
        orca.log(`thumbs fill failed: ${errMsg(e)}`)
      }
    }
    return {
      rev: indexer.rev,
      indexing: scan !== null,
      scope,
      context,
      items,
      sessions,
      pins,
      hidden: marks.hidden,
      sources: srcs,
      lastIndexedAt: indexer.lastIndexedAt,
      ...(((e) => (e ? { error: e } : {}))(error ?? dirsError ?? scanError ?? (pinsFailed ? 'ピン留めを読めませんでした' : marks.failed ? '「一覧から消したもの」と名前の変更を読めませんでした' : undefined)))
    }
  }

  async function refresh(full: boolean): Promise<{ started: boolean; reason?: string }> {
    if (disposed) return { started: false, reason: '止めているところです' }
    // With nothing asked for yet, a refresh covers everything (the panel's default scope is "all").
    if (known.size === 0) allWantedAt = Date.now()
    if (full) {
      scan?.abort()
      // Hold the slot while clearing so a list/pin in the gap neither posts "not indexing" nor starts a scan.
      const gate = new AbortController()
      scan = gate
      scanError = null
      thumbClearFailed = false
      scannedAt.clear()
      try {
        await indexer.clear()
        try {
          await thumbs?.clearAll()
        } catch (e) {
          thumbClearFailed = true
          scanError = 'プレビューの控えを消せませんでした'
          orca.log(`thumbnail cache clear failed: ${errMsg(e)}`)
        }
      } catch (e) {
        if (scan === gate) scan = null
        throw e
      }
      if (scan !== gate) return { started: false, reason: '別の読み込みに置き換わりました' }
      scan = null
    }
    return { started: startScan() }
  }

  async function findItem(key: string): Promise<Item | null> {
    if (typeof key !== 'string' || !key || key.length > 500) throw invalid('invalid key')
    await waitLoaded()
    return allItems().items.find((i) => i.key === key) ?? null
  }

  async function openExternally(item: Item, why: string): Promise<OpenResult> {
    if (!deps.openExternal) return { ok: false, reason: why }
    try {
      await deps.openExternal(item.url)
      return { ok: true, where: 'external' }
    } catch (e) {
      orca.log(`open external failed: ${errMsg(e)}`)
      return { ok: false, reason: `${why}。既定のブラウザでも開けませんでした: ${errMsg(e)}` }
    }
  }

  async function loadOpenTabs(): Promise<OpenTab[]> {
    if (openTabs) return openTabs
    let stored: OpenTab[] = []
    try {
      stored = asOpenTabs(await orca.storage.get('openTabs'))
    } catch (e) {
      orca.log(`openTabs read failed: ${errMsg(e)}`)
    }
    openTabs ??= stored
    return openTabs
  }

  /** Saved in the background: losing it only costs a new tab on the next click. */
  function saveOpenTabs(next: OpenTab[]): void {
    openTabs = next
    orca.storage.set('openTabs', next).catch((e) => orca.log(`openTabs write failed: ${errMsg(e)}`))
  }

  const forgetTab = (page: string): void => saveOpenTabs((openTabs ?? []).filter((t) => t.page !== page))

  type BrowserTab = { browserPageId: string; url: string; active?: unknown }
  /** The browser tabs open in `target`, or null when the CLI could not say. */
  async function listTabs(target: string): Promise<BrowserTab[] | null> {
    try {
      const r = (await deps.runCli(tabListArgs(target), cfg.openTimeoutMs, settings.cliPath)) as { tabs?: unknown } | null
      if (!Array.isArray(r?.tabs)) return null
      return (r.tabs as Partial<BrowserTab>[]).filter(
        (t): t is BrowserTab => typeof t.browserPageId === 'string' && /^[A-Za-z0-9-]{1,100}$/.test(t.browserPageId) && typeof t.url === 'string'
      )
    } catch (e) {
      orca.log(`open: tab list failed: ${errMsg(e)}`)
      return null
    }
  }

  type Focused = { state: 'ok' | 'gone' | 'failed' | 'late'; afterwards?: Promise<boolean> }
  /**
   * 'gone': Orca says the tab is not there. 'failed' / 'late': it did not work (in time), but the tab may
   * still be open. Before its first command on a tab, Orca closes a left-over helper program for that tab
   * and gives up after 3 s ("Could not reset stale helper session"), so a switch can take that long and
   * then fail. `afterwards` tells whether a late one still brought its tab to the front.
   */
  async function focusTab(page: string, target: string, waitMs: number): Promise<Focused> {
    const run = deps.runCli(tabFocusArgs(page, target), cfg.openTimeoutMs, settings.cliPath).then(
      () => 'ok' as const,
      (e) => {
        orca.log(`open: could not focus tab ${page}: ${errMsg(e)}`)
        return /not found/i.test(errMsg(e)) ? ('gone' as const) : ('failed' as const)
      }
    )
    const state = await within(run, waitMs)
    if (state !== 'late') return { state }
    orca.log(`open: tab ${page} did not come to the front within ${waitMs}ms`)
    return { state, afterwards: run.then((r) => r === 'ok') }
  }

  type Pane = { how: 'shown' | 'joined' | 'none'; page?: string; afterwards?: Promise<boolean> }
  /**
   * 'beside': puts the artifact pane in front, so the next `tab create` lands in it.
   * `shown`: the item's own tab (`page`) was still open and is now in front. `joined`: an artifact pane is in front.
   * `none`: there is none, or it did not come to the front: open beside the current pane, never try again.
   * `open`: the tabs open now when the CLI is quick; with a cold CLI (1.5 s a run) the tab we remember is
   * tried at once and the list fetched at the same time, in case that tab is gone.
   */
  async function toArtifactPane(target: string, url: string, changedAt: number, open: BrowserTab[] | null): Promise<Pane> {
    const known = await loadOpenTabs()
    let waitMs = open ? cfg.switchWaitMs : cfg.coldSwitchWaitMs
    const own = reusableTab(known, target, url, changedAt)
    const listing = open ? Promise.resolve(open) : listTabs(target)
    const showsOwn = (now: BrowserTab | undefined): boolean =>
      // (that id is only learned after the load; read again: it may have been learned meanwhile)
      !now || loadingTabs.has(now.browserPageId) || (!!own && stillShows(now.url, openTabs?.find((t) => t.page === own.page) ?? own))
    const arrived = async (page: string): Promise<Pane> => {
      if (page !== own?.page) return { how: 'joined' }
      if (showsOwn((await listing)?.find((t) => t.browserPageId === page))) return { how: 'shown', page }
      forgetTab(page) // the owner went to another page in that tab: leave it, open a new one beside it
      return { how: 'joined' }
    }
    /** Any open tab showing an artifact or chat visual: the active one, else the last one we opened, else the last listed. */
    const anchorIn = (tabs: BrowserTab[], not?: string): string | undefined => {
      const ours = tabs.filter((t) => t.browserPageId !== not && (OPEN_URL.test(t.url) || known.some((k) => k.page === t.browserPageId)))
      const last = latestTab(known, target)?.page
      return (ours.find((t) => t.active === true) ?? ours.find((t) => t.browserPageId === last) ?? ours[ours.length - 1])?.browserPageId
    }
    let page: string | undefined
    if (open) {
      const now = own && open.find((t) => t.browserPageId === own.page)
      if (own && !now) forgetTab(own.page)
      if (now && showsOwn(now)) {
        page = now.browserPageId
        if (loadingTabs.has(page)) {
          if (now.active === true) return { how: 'shown', page }
          waitMs = cfg.coldSwitchWaitMs // better than a second tab of a page that is on its way
        }
      } else {
        const since = Date.now() - cfg.justOpenedMs
        if (open.some((t) => (loadingTabs.get(t.browserPageId) ?? 0) > since)) return { how: 'joined' }
        page = anchorIn(open)
      }
    } else page = (own ?? latestTab(known, target))?.page
    let r: Focused = page ? await focusTab(page, target, waitMs) : { state: 'gone' }
    if (r.state === 'gone') {
      if (page) forgetTab(page)
      page = anchorIn((await listing) ?? [], page)
      if (page) r = await focusTab(page, target, waitMs)
    }
    return page && r.state === 'ok' ? arrived(page) : { how: 'none', afterwards: r.afterwards }
  }

  /** In the background, after the tab opened: remembers which id claude.ai sent it on to. */
  async function rememberLanded(page: string, target: string): Promise<void> {
    const now = (await listTabs(target))?.find((t) => t.browserPageId === page)
    if (!now || !openTabs || disposed) return
    const next = learnLanded(openTabs, page, now.url)
    if (next !== openTabs) saveOpenTabs(next)
  }

  /** The new tab for `url`, as soon as Orca lists it; null when `stop` settles first or the list fails. */
  async function appears(url: string, target: string, before: BrowserTab[], stop: Promise<unknown>): Promise<string | null> {
    let over = false
    void stop.then(() => (over = true))
    while (!over && !disposed) {
      const now = await listTabs(target)
      if (!now) return null
      const fresh = now.filter((t) => !before.some((b) => b.browserPageId === t.browserPageId))
      // right after it opened a tab may have no address yet
      const page = newTabOf(url, fresh, []) ?? fresh.find((t) => t.active === true && /^(about:blank)?$/.test(t.url))?.browserPageId
      if (page) return page
      await within(stop, cfg.tabPollMs)
    }
    return null
  }

  type Created = { page: string | null; loaded: Promise<unknown> }
  /**
   * Opens the URL in a new tab and shows it; `page` is null when Orca did not report one. `tab create`
   * answers only once the page has loaded, but the tab is in front long before that: with a quick CLI
   * (`before` = the tabs open until now) this returns as soon as the tab is there, and `loaded` later.
   */
  async function createTab(url: string, target: string, split: 'right' | undefined, web: boolean, before: BrowserTab[] | null): Promise<Created> {
    const create = (focus: boolean) => deps.runCli(tabCreateArgs(url, target, split, web, focus), cfg.openTimeoutMs, settings.cliPath)
    const creating = create(!createCannotFocus).catch((e) => {
      if (createCannotFocus || !/unknown flag/i.test(errMsg(e))) throw e
      createCannotFocus = true
      return create(false)
    })
    const settled = creating.then(
      () => {},
      () => {}
    )
    if (before) {
      const page = await appears(url, target, before, settled)
      if (page && !createCannotFocus) return { page, loaded: settled }
    }
    let created: unknown
    try {
      created = await creating
    } catch (e) {
      // When loading takes too long the tab is usually there already: look for it, so the item is not
      // opened a second time somewhere else.
      if (!(e instanceof CliError) || e.code !== 'cli_timeout') throw e
      const page = newTabOf(url, (await listTabs(target)) ?? [], await loadOpenTabs())
      if (!page) throw e
      orca.log(`open: the page is still loading in tab ${page}`)
      created = { browserPageId: page }
    }
    const page = extractPageId(created)
    if (!page) orca.log(`open: tab create returned no page id (output: ${snippet(created)})`)
    // The tab is already open, so a failed focus is logged, not reported as a failed open.
    else if (createCannotFocus) await focusTab(page, target, cfg.coldSwitchWaitMs)
    return { page, loaded: Promise.resolve() }
  }

  /**
   * Runs `place` after the open before it has its tab in place, so two quick clicks share one pane
   * instead of each splitting the window. A stuck one is waited for only so long.
   */
  async function inTurn<T>(place: () => Promise<T>): Promise<T> {
    const before = placing
    let done!: () => void
    placing = new Promise((r) => (done = r))
    await within(before, cfg.turnWaitMs)
    try {
      return await place()
    } finally {
      done()
    }
  }

  /** When the visual's file last changed on disk; a tab opened before that shows the old page. */
  function fileChangedAt(p: string): number | null {
    if (deps.fileChangedAt) return deps.fileChangedAt(p)
    try {
      return statSync(p).mtimeMs
    } catch {
      return null
    }
  }

  /**
   * Opens the item in Orca's browser: in the focused workspace when there is one, else in the folder
   * of the Bot / workspace that made it (Bot folders are Orca folder workspaces, so this works on the
   * Bot screen too). When Orca refuses both, the default browser opens it instead.
   * `clickedAt` (panel clock, same machine) is only for the timing line in the log.
   */
  async function open(key: string, mode: OpenMode = 'tab', clickedAt?: number): Promise<OpenResult> {
    if (typeof key !== 'string' || !key) throw invalid('key is required')
    if (mode !== 'tab' && mode !== 'beside') throw invalid('mode must be "tab" or "beside"')
    const t0 = Date.now()
    const warming = deps.warmCli?.(cfg.warmWaitMs, settings.cliPath).catch(() => false)
    let item: Item | null
    try {
      item = await findItem(key)
    } catch (e) {
      orca.log(`open: index query failed: ${errMsg(e)}`)
      return { ok: false, reason: `一覧を読めませんでした: ${errMsg(e)}` }
    }
    if (!item) return { ok: false, reason: '一覧に見つかりません。更新してください' }
    // the owner's own "開く先を変える" address wins over the found one
    try {
      const own = asOpenUrls(await orca.storage.get('openUrls'))[item.key]
      if (own && own !== item.url) item = { ...item, openUrl: own }
    } catch (e) {
      orca.log(`open: openUrls read failed: ${errMsg(e)}`)
    }
    const web = !!item.openUrl
    const url = item.openUrl || item.url
    if (typeof url !== 'string' || !(web ? cleanOpenUrl(url) === url : OPEN_URL.test(url))) {
      return { ok: false, reason: 'https://claude.ai/... か file:///... 以外は開きません' }
    }
    let changedAt = item.updatedAt
    if (!web && item.kind === 'visual') {
      const file = item.filePath ?? fileURLToPath(item.url)
      if (!(deps.fileExists ?? existsSync)(file)) {
        return { ok: false, reason: 'ファイルが消えています（チャットの作業フォルダが片付けられました）' }
      }
      changedAt = Math.max(changedAt, fileChangedAt(file) ?? 0)
    }
    const targets: string[] = []
    const sc = await scopeContext('repo')
    if (sc.context.worktreePath) targets.push(sc.context.worktreePath)
    const own = item.orphan ? null : sources!.resolve(item.lastCwd, await knownWorkspaces()).openPath
    if (own && !targets.some((t) => rootKey(t) === rootKey(own))) targets.push(own)
    let lastError = 'Orca の中に開く場所がありません'
    const quick = (await warming) ?? false
    const tReady = Date.now()
    const wait = typeof clickedAt === 'number' && clickedAt > 0 ? `click->worker ${t0 - clickedAt}ms, ` : ''
    const shownItem = item
    /** 'beside': the first item opens in a split beside the current pane (the Bot chat); later ones join
     *  that pane as tabs, so items never split against each other. 'tab': the pane in front. */
    const place = async (target: string): Promise<void> => {
      const mine = ++openCount
      const tTurn = Date.now()
      const before = quick ? await listTabs(target) : null
      const pane: Pane = mode === 'beside' ? await toArtifactPane(target, url, changedAt, before) : { how: 'none' }
      const tPane = Date.now()
      let page = pane.page ?? null
      let loaded: Promise<unknown> = Promise.resolve()
      if (pane.how !== 'shown') {
        ;({ page, loaded } = await createTab(url, target, mode === 'beside' && pane.how === 'none' ? 'right' : undefined, web, before))
        if (page) saveOpenTabs(addTab(await loadOpenTabs(), { page, target, url, at: t0 }))
      }
      orca.log(
        `open ${shownItem.key}: ${pane.how}; ${quick ? 'quick' : 'cold'} cli, ${wait}prepare ${tReady - t0}ms, turn ${tTurn - tReady}ms, pane ${tPane - tTurn}ms, create ${Date.now() - tPane}ms`
      )
      const opened = page
      if (!opened) return
      if (quick && pane.how !== 'shown') {
        loadingTabs.set(opened, Date.now())
        void loaded.then(() => loadingTabs.delete(opened))
      }
      // A switch given up on may still bring its older tab to the front: put the new one back there.
      void pane.afterwards?.then((came) => {
        if (came && mine === openCount && !disposed) void focusTab(opened, target, cfg.coldSwitchWaitMs)
      })
      void loaded.then(async () => {
        if (disposed) return
        if (!web && shownItem.kind === 'claude') {
          if (pane.how !== 'shown') void rememberLanded(opened, target)
          thumbs?.captureOpened(opened, { ...shownItem })
        }
        // Any first command makes Orca set up the tab for commands (see focusTab). Doing that now, with one
        // that does nothing, keeps it out of the click that comes back to this tab.
        if (!quick || pane.how === 'shown') return
        setTimeout(() => {
          if (!disposed) void deps.runCli(evalArgs(opened, '0'), cfg.openTimeoutMs, settings.cliPath).catch(() => {})
        }, cfg.primeDelayMs).unref?.()
      })
    }
    for (const target of targets) {
      try {
        await inTurn(() => place(target))
        return { ok: true, where: 'orca' }
      } catch (e) {
        if (e instanceof CliError && e.code === 'cli_not_found') return { ok: false, reason: errMsg(e) }
        lastError = errMsg(e)
        orca.log(`open in ${target} failed: ${lastError}`)
      }
    }
    return openExternally(web ? { ...item, url } : item, `Orca の中で開けませんでした（${lastError}）`)
  }

  async function thumb(key: string): Promise<ThumbResult> {
    if (!thumbs) return { kind: 'none', reason: 'Previews unavailable' }
    const item = await findItem(key)
    if (!item) return { kind: 'none', reason: 'Item not found in the index' }
    return thumbs.get(item)
  }

  async function thumbStore(key: string, rev: string, dataUrl: string): Promise<{ ok: boolean; reason?: string }> {
    if (!thumbs) return { ok: false, reason: 'Previews unavailable' }
    const item = await findItem(key)
    if (!item) return { ok: false, reason: 'Item not found in the index' }
    return thumbs.store(item, rev, dataUrl)
  }

  /** Serialised: two quick pins must not read the same list and lose one. */
  function pin(key: string, pinned: boolean): Promise<{ pins: string[] }> {
    if (typeof key !== 'string' || !key || key.length > 500) throw invalid('invalid key')
    const run = async (): Promise<{ pins: string[] }> => {
      const rest = (await readPinsStrict()).filter((k) => k !== key)
      const pins = pinned ? [...rest, key].slice(-MAX_PINS) : rest
      await orca.storage.set('pins', pins)
      postChanged()
      return { pins }
    }
    return serial(run)
  }

  /** Removes an item from the list or brings it back. Only the plugin's storage changes. */
  function hide(key: string, hidden: boolean): Promise<{ hidden: string[] }> {
    if (typeof key !== 'string' || !key || key.length > 500) throw invalid('invalid key')
    return serial(async () => {
      const next = setHidden(asKeys(await orca.storage.get('hidden')), key, hidden)
      await orca.storage.set('hidden', next)
      postChanged()
      return { hidden: next }
    })
  }

  /** The owner's own title for an item; '' (or the original title) goes back to the original. */
  function rename(key: string, title: string): Promise<{ titles: Record<string, string> }> {
    if (typeof key !== 'string' || !key || key.length > 500) throw invalid('invalid key')
    if (typeof title !== 'string' || title.length > 2000) throw invalid('title must be a string')
    return serial(async () => {
      let original: string | undefined
      try {
        original = (await findItem(key))?.title
      } catch {
        original = undefined
      }
      const next = setTitle(asTitles(await orca.storage.get('titles')), key, title, original)
      await orca.storage.set('titles', next)
      postChanged()
      return { titles: next }
    })
  }

  /** The owner's own address to open an item at (http/https only); '' (or the found URL) goes back to the original. */
  function setOpen(key: string, url: string): Promise<{ openUrls: Record<string, string> }> {
    if (typeof key !== 'string' || !key || key.length > 500) throw invalid('invalid key')
    if (typeof url !== 'string' || url.length > 4000) throw invalid('url must be a string')
    if (url.trim() && !cleanOpenUrl(url)) throw invalid('http:// か https:// で始まる URL だけ使えます')
    return serial(async () => {
      let original: string | undefined
      try {
        original = (await findItem(key))?.url
      } catch {
        original = undefined
      }
      const next = setOpenUrl(asOpenUrls(await orca.storage.get('openUrls')), key, url, original)
      await orca.storage.set('openUrls', next)
      postChanged()
      return { openUrls: next }
    })
  }

  /** Chat visuals only: the one HTML file goes to the Recycle Bin, then the item is hidden. */
  async function deleteFile(key: string): Promise<DeleteFileResult> {
    if (typeof key !== 'string' || !key || key.length > 500) throw invalid('invalid key')
    const item = await findItem(key)
    if (!item) return { ok: false, reason: '一覧に見つかりません。読み込み直してください' }
    const ok = deletableFile(item, scratchDir(), pathsEnv().platform)
    if ('reason' in ok) return { ok: false, reason: ok.reason }
    try {
      await (deps.checkFile ?? assertPlainFile)(ok.file)
    } catch (e) {
      return { ok: false, reason: `ファイルを消せません: ${errMsg(e)}` }
    }
    let recycled: boolean
    try {
      ;({ recycled } = await (deps.trashFile ?? defaultTrasher)(ok.file))
    } catch (e) {
      orca.log(`delete ${ok.file} failed: ${errMsg(e)}`)
      return { ok: false, reason: `ファイルを消せませんでした: ${errMsg(e)}` }
    }
    orca.log(`deleted ${ok.file} (${recycled ? 'recycle bin' : 'unlinked'})`)
    orphans = orphans.filter((o) => o.key !== key)
    try {
      const { hidden } = await hide(key, true)
      return { ok: true, recycled, hidden }
    } catch (e) {
      orca.log(`hide after delete failed: ${errMsg(e)}`)
      return { ok: true, recycled }
    }
  }

  async function activate(o: OrcaWorkerApi): Promise<void> {
    orca = o
    disposed = false
    try {
      settings = readSettings(await orca.settings.get())
    } catch (e) {
      orca.log(`settings read failed: ${errMsg(e)}`)
    }
    sources = createSourceResolver(pathsEnv(), (m) => orca.log(m))
    buildIndexer()
    thumbs = createThumbManager({
      dir: deps.thumbsDir ?? thumbsDir(pathsEnv()),
      log: (m) => orca.log(m),
      enabled: () => settings.visualPreviews && !disposed,
      browser: () => findBrowser(settings.browserPath, pathsEnv()),
      runCli: (args, timeoutMs) => deps.runCli(args, timeoutMs, settings.cliPath),
      onStored: () => {
        if (!disposed) postChanged()
      },
      io: deps.thumbIo?.io,
      proc: deps.thumbIo?.proc
    })

    disposables.push(
      orca.panels.handle('artifacts.list', (input) => list(((input as { scope?: Scope } | undefined)?.scope ?? 'all') as Scope)),
      orca.panels.handle('artifacts.refresh', (input) => refresh(Boolean((input as { full?: boolean } | undefined)?.full))),
      orca.panels.handle('artifacts.open', (input) => {
        const i = (input ?? {}) as { key?: string; mode?: OpenMode; clickedAt?: number }
        return open(i.key as string, i.mode ?? 'tab', i.clickedAt)
      }),
      // The owner is about to pick something: have a CLI process waiting by then.
      orca.panels.handle('artifacts.warm', async () => {
        void deps.warmCli?.(0, settings.cliPath).catch(() => {})
        return { ok: true }
      }),
      orca.panels.handle('artifacts.hide', async (input) =>
        hide((input as { key: string })?.key, Boolean((input as { hidden: boolean })?.hidden))
      ),
      orca.panels.handle('artifacts.rename', async (input) =>
        rename((input as { key: string })?.key, (input as { title: string })?.title)
      ),
      orca.panels.handle('artifacts.setOpenUrl', async (input) =>
        setOpen((input as { key: string })?.key, (input as { url: string })?.url)
      ),
      orca.panels.handle('artifacts.deleteFile', (input) => deleteFile((input as { key: string })?.key)),
      orca.panels.handle('artifacts.thumb', (input) => thumb((input as { key: string } | undefined)?.key as string)),
      orca.panels.handle('artifacts.thumbStore', (input) => {
        const i = input as { key: string; rev: string; dataUrl: string } | undefined
        return thumbStore(i?.key as string, i?.rev as string, i?.dataUrl as string)
      }),
      orca.panels.handle('artifacts.pin', async (input) =>
        pin((input as { key: string })?.key, Boolean((input as { pinned: boolean })?.pinned))
      ),
      orca.events.on('workspace.changed', () => {
        workspacesCache = null
        sources?.reset()
        postChanged()
      }),
      orca.events.on('agent.status.changed', (p) => {
        if (p.state !== 'done' && p.state !== 'waiting') return
        if (debounce) clearTimeout(debounce)
        debounce = setTimeout(() => {
          debounce = null
          startScan()
        }, cfg.debounceMs)
      }),
      orca.settings.onDidChange(() => {
        void (async () => {
          try {
            const next = readSettings(await orca.settings.get())
            const dirsChanged = next.claudeDirs !== settings.claudeDirs
            if (!next.visualPreviews) thumbs?.abortAll()
            settings = next
            if (!dirsChanged) return
            scan?.abort()
            scan = null
            scannedAt.clear()
            buildIndexer()
            postChanged()
          } catch (e) {
            orca.log(`settings change failed: ${errMsg(e)}`)
          }
        })()
      })
    )
    orca.log('artifacts worker ready')
  }

  async function deactivate(): Promise<void> {
    disposed = true
    scan?.abort()
    scan = null
    thumbs?.abortAll()
    if (trailing) clearTimeout(trailing)
    if (debounce) clearTimeout(debounce)
    trailing = debounce = null
    for (const d of disposables.splice(0)) {
      try {
        d.dispose()
      } catch (e) {
        orca.log(`dispose failed: ${errMsg(e)}`)
      }
    }
    deps.killCli()
  }

  return { activate, deactivate }
}

/** Hands a claude.ai, file:/// or the owner's own http(s) URL to the OS so the default browser opens it. No shell. */
function openInDefaultBrowser(url: string): Promise<void> {
  if (!(OPEN_URL.test(url) || cleanOpenUrl(url) === url) || /[\s\u0000-\u001f"]/.test(url)) return Promise.reject(new Error('refused URL'))
  const [cmd, args]: [string, string[]] =
    process.platform === 'win32'
      ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]]
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true, shell: false, timeout: 15_000 }, (err) => (err ? reject(err) : resolve()))
  })
}

// Real wiring. The indexer is imported lazily so this module loads even where it is not needed.
let instance: ReturnType<typeof createWorker> | null = null

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  const { Indexer } = await import('./indexer/index.ts')
  const runner = createCliRunner(undefined, undefined, (m) => orca.log(m))
  const warm = createWarmCli({
    platform: process.platform,
    exists: existsSync,
    env: childEnv(process.env, process.platform, os.homedir()),
    log: (m) => orca.log(m)
  })
  instance = createWorker({
    createIndexer: (opts) => new Indexer(opts) as unknown as IndexerLike,
    async runCli(args, timeoutMs, cliPathSetting) {
      const cli = resolveCli(cliPathSetting, defaultFinderEnv())
      if (!cli) throw new CliError('cli_not_found', CLI_HINT)
      if (warm.isReady() && (args[0] === 'tab' || args[0] === 'eval')) {
        return readAnswer(await warm.run(args, timeoutMs), (m) => orca.log(m))
      }
      return runner.run(cli, args, timeoutMs)
    },
    async warmCli(waitMs, cliPathSetting) {
      const cli = resolveCli(cliPathSetting, defaultFinderEnv())
      if (!cli) return false
      warm.start(cli)
      return warm.ready(waitMs)
    },
    killCli: () => {
      warm.stop()
      runner.killAll()
    },
    openExternal: (url) => openInDefaultBrowser(url)
  })
  await instance.activate(orca)
}

export async function deactivate(): Promise<void> {
  await instance?.deactivate()
  instance = null
}
