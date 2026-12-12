// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
export {}

export type Decision = { question: string; options: string[] }

/** One thing the owner has to do, decide or look at: a bot item in "needs you". */
export type OwnerAction = {
  key: string
  bot: string
  number: number
  title: string
  /** What the bot asked, without the options; null when it asked nothing. */
  question: string | null
  decisions: Decision[]
  /** The chat the item came from; null when the item has none. */
  chat: { id: string; title: string; kind: string } | null
  updatedAt: number
  createdAt: number
}

export type ActionsAnswer = {
  actions: OwnerAction[]
  bots: string[]
  /** Bots whose items could not be read, with why. */
  failures: { bot: string; message: string }[]
  fetchedAt: number
}

declare module 'orca' {
  interface PluginRequests {
    /** Every bot's needs-you items, read through the orca CLI. */
    'actions.list': { output: ActionsAnswer }
    /** Opens an item's source chat in its bot's tab bar. */
    'actions.openChat': {
      input: { bot: string; chatId: string }
      output: { opened: boolean; message?: string }
    }
  }
}
