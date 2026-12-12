// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
export {}

/** One URL added to the queue. */
export type SentEntry = { url: string; sentAt: number }

export type InboxState = {
  bot: string
  /** The chat Curator's 5-minute automation runs in, for the "open" link. */
  chatId: string
  /** Newest first, at most HISTORY_SHOWN. */
  history: SentEntry[]
}

export type SendResult = InboxState & {
  /** Added to queue.jsonl. */
  sent: string[]
  /** Already added within the last 24 hours: not added again. */
  duplicates: { url: string; sentAt: number }[]
  /** Words that are not http(s) URLs. */
  invalid: string[]
  failed: { url: string; message: string }[]
}

declare module 'orca' {
  interface PluginRequests {
    'inbox.state': { output: InboxState }
    /** Appends every new http(s) URL in `text` to %APPDATA%\verdict-inbox\queue.jsonl. */
    'inbox.send': { input: { text: string }; output: SendResult }
    /** Opens the chat in Curator's tab bar. */
    'inbox.openChat': { output: { opened: boolean; message?: string } }
  }
  interface PluginPanelEvents {
    /** After URLs are added, or when the chat id changes. */
    'inbox.changed': InboxState
  }
}
