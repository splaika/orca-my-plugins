// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
export {}

/** A task's state on the board: tasks/<id>.status, the only thing that decides it. */
export type Status = 'todo' | 'doing' | 'waiting' | 'snoozed' | 'done'

/** What came back on a task, as the mail watcher records it in tasks/<id>.wait. */
export type Reply = {
  kind: 'answer' | 'checking' | 'question' | 'none'
  who: string
  summary: string
  /** When the mailbox was last looked at for this task; null when not recorded. */
  checkedAt: number | null
}

export type Task = {
  id: string
  title: string
  /** Never 'done': done tasks are not open. */
  status: Status
  /** The day the board groups it by (YYYY-MM-DD): the snooze's end when snoozed, the next check
   *  when waiting, else the due date. Null when the board has no usable date. */
  due: string | null
  why: string
  /** The project's name, or null when it has none worth showing. */
  project: string | null
  reply: Reply | null
}

export type Goal = { id: string; title: string; due: string }

/** Every open task and goal as of `readAt`. Grouping by date happens when the panel draws. */
export type Snapshot = {
  readAt: number
  tasks: Task[]
  goals: Goal[]
  /** Open tasks left out because their project is inactive. */
  hidden: number
  /** Inbox items nobody has decided on yet (inbox/<id>.status "new"). */
  undecided: number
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
