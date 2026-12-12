// Sample states shared by panel tests and check scenarios. Times are fixed so shots are stable.
import type { InboxState } from './protocol'

export const NOW = 1797000000000
const MIN = 60 * 1000
const CHAT = 'ba9f59a7-9a67-4ae9-9585-1da0d3d5cda1'

/** First open: nothing queued yet. */
export const emptyState: InboxState = { bot: 'Curator', chatId: CHAT, history: [] }

export const usedState: InboxState = {
  bot: 'Curator',
  chatId: CHAT,
  history: [
    { url: 'https://orca.dev/plugins/atoy0m0/orca-worker-explorer', sentAt: NOW - 4 * MIN },
    { url: 'https://x.com/someone/status/1866000000000000000', sentAt: NOW - 95 * MIN },
    { url: 'https://zenn.dev/example/articles/orca-bots-in-practice', sentAt: NOW - 26 * 60 * MIN }
  ]
}
