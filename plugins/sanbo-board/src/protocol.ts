// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
export {}

/** What came back on a task, as the board's replies/<task id> records it. */
export type Reply = {
  kind: 'answer' | 'checking' | 'question' | 'none'
  who: string
  summary: string
  /** Who does what next, in one line; empty when not recorded. */
  next: string
  /** When the mailbox was last looked at for this task; null when not recorded. */
  checkedAt: number | null
}

export type Task = {
  id: string
  title: string
  /** YYYY-MM-DD, or null when the board has no usable date. */
  due: string | null
  why: string
  /** The project's name, or null when it has none worth showing. */
  project: string | null
  /** YYYY-MM-DD the task is put off to; null when it is not. */
  snooze: string | null
  reply: Reply | null
  /** The title or reason says the task waits on someone. */
  waiting: boolean
}

export type Goal = { id: string; title: string; due: string; snooze: string | null }

/** Every open task and goal as of `readAt`. Grouping by date happens when the panel draws. */
export type Snapshot = {
  readAt: number
  tasks: Task[]
  goals: Goal[]
  /** Open tasks left out because the board hides their project. */
  hidden: number
}

export type ProblemCode =
  | 'no_url'
  | 'bad_url'
  | 'no_claude'
  | 'timeout'
  | 'reader_missing'
  | 'no_server'
  | 'read_failed'
  | 'bad_output'

export type BoardAnswer = {
  snapshot: Snapshot | null
  boardUrl: string | null
  /** Why the last read failed; null after a good one. `detail` is the raw reason. */
  problem: { code: ProblemCode; detail: string } | null
}

declare module 'orca' {
  interface PluginRequests {
    /** The last good copy, at once; reads nothing from claude.ai. */
    'board.get': { output: BoardAnswer }
    /** Reads the board from claude.ai now. */
    'board.refresh': { output: BoardAnswer }
  }
}
