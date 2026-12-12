// Shared data model: the worker builds it, the panel renders it (panel JS mirrors these shapes).
// All timestamps are epoch milliseconds. All paths are absolute, as found on disk (Windows: backslashes).

export type ItemKind = 'claude' | 'visual'

/** One publish (create or update) of an item, newest last. Capped at MAX_VERSIONS per item. */
export type ItemVersion = {
  at: number
  sessionId: string
  /** claude: 'create' when the publish had no `url` input, else 'update'. visual: always 'create'. */
  action: 'create' | 'update'
  /** claude: toolUseResult.version (opaque string id) when present. */
  version?: string
}

/** A chat session that produced or updated an item. */
export type SessionRef = {
  sessionId: string
  /** Last `ai-title`/`custom-title` seen in that transcript; may be absent. */
  title?: string
  /** `cwd` of the session's lines (the worktree or a subfolder of it). */
  cwd: string
  /** `entrypoint` of the session's lines: 'orca' | 'cli' | 'claude-desktop' | 'sdk-cli' | ... */
  entrypoint?: string
  gitBranch?: string
  firstAt: number
  lastAt: number
  /** Absolute path of the transcript file. */
  transcriptPath: string
}

export type Item = {
  /** claude: 'claude:<slug>' (slug from claude.ai/(code/)artifact/<slug>). visual: 'visual:<chatId>/<file>'. */
  key: string
  kind: ItemKind
  /** claude: canonical URL as published. visual: file:/// URL of filePath. */
  url: string
  /** visual only: absolute path of the HTML file. */
  filePath?: string
  /** The title shown: the owner's own name for it when they renamed it in the panel. */
  title: string
  /** The title as found (transcript / file) when `title` is the owner's rename; absent otherwise. */
  originalTitle?: string
  /** The owner's own "open this instead" address (http/https) set in the panel; `url` stays the original. */
  openUrl?: string
  /** claude: the publish `description` input when given. */
  description?: string
  /** claude: Artifact type URL when created from a type (deck, doc, dashboard...). */
  artifactType?: string
  firstSeenAt: number
  updatedAt: number
  publishCount: number
  versions: ItemVersion[]
  /** Session ids, in first-seen order; details in ListResponse.sessions. */
  sessionIds: string[]
  /** `cwd` of the latest publish. */
  lastCwd: string
  /** Rev token of the stored preview thumbnail (absent = none yet). Changes when a newer one is stored. */
  thumb?: string
  /** visual only: the HTML file is gone (chat scratch folder cleaned up). The row stays, greyed. */
  missing?: boolean
  /** visual only: found in Orca's chat scratch folder, but no Claude transcript points to it. */
  orphan?: boolean
  /** Where the item came from (Bot or project), from `lastCwd`. Filled by the worker's list. */
  source?: ItemSource
}

/** The Orca Bot (cwd under ~/.orca/bots/<folder>) or project folder that made an item. */
export type ItemSource = {
  kind: 'bot' | 'project'
  /** Bot name (from the folder's bot.json) or the project / worktree name. */
  name: string
}

/** One entry of the source filter: a Bot or project and how many listed items it made. */
export type SourceCount = ItemSource & { count: number }

/** Answer of `artifacts.thumb`. */
export type ThumbResult =
  /** A stored thumbnail (JPEG, ~480×300). */
  | { kind: 'ready'; rev: string; dataUrl: string }
  /** A full-size capture the worker could not downscale itself: the panel crops `crop` (CSS px of
   *  the capture) to 480×300 cover/top, encodes JPEG and sends it back with `artifacts.thumbStore`. */
  | { kind: 'raw'; rev: string; dataUrl: string; crop: { x: number; y: number; w: number; h: number } | null }
  /** A visual's capture was queued; `artifacts.changed` follows when it is stored. */
  | { kind: 'capturing' }
  /** Nothing available (claude item never opened, previews disabled, no browser, capture failed). */
  | { kind: 'none'; reason?: string }

export type WorktreeRef = {
  path: string
  name: string
  branch: string | null
  /** True for the focused worktree. */
  current: boolean
}

/** 'all' = every Claude transcript on this PC, no workspace needed (the default). */
export type Scope = 'all' | 'repo' | 'worktree'

export type ListContext = {
  /** Null when no workspace is focused or it could not be resolved to a local path. */
  worktreePath: string | null
  worktreeName: string | null
  repoName: string | null
  /** Worktrees considered for the requested scope (one for 'worktree'). */
  worktrees: WorktreeRef[]
}

export type ListResponse = {
  /** Increases whenever the index changes; panels re-request on `artifacts.changed`. */
  rev: number
  /** True while a background scan is running; items may be incomplete. */
  indexing: boolean
  scope: Scope
  context: ListContext
  /** Sorted by updatedAt desc. 'all': every item; otherwise only items whose sessions' cwd lies inside a scoped worktree. */
  items: Item[]
  /** Referenced by Item.sessionIds. */
  sessions: Record<string, SessionRef>
  pins: string[]
  /** Keys the owner removed from the list (reversible; items stay in `items`, the panel hides them). */
  hidden: string[]
  /** Sources of the listed items that are not hidden, most items first: the panel's Bot / project filter. */
  sources: SourceCount[]
  lastIndexedAt: number | null
  /** Human-readable problem to show in the panel (e.g. no workspace, projects dir missing). */
  error?: string
}

export type OpenTarget = 'orca'
/** `where`: 'orca' = a tab in Orca's browser; 'external' = the default browser (Orca had no place to open it). */
export type OpenResult = { ok: boolean; reason?: string; where?: 'orca' | 'external' }
/** How `artifacts.open` shows the item: a new tab, or a split pane to the right of the current one. */
export type OpenMode = 'tab' | 'beside'

export const MAX_VERSIONS = 50

/** Answer of `artifacts.deleteFile`: `recycled` = moved to the Recycle Bin / Trash, false = deleted outright. */
export type DeleteFileResult = { ok: boolean; reason?: string; recycled?: boolean; hidden?: string[] }
