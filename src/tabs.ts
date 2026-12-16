// The browser tabs this plugin opened, so a second click goes back to the tab instead of loading the
// page again. Pure helpers; the worker keeps the list in the plugin's storage.

/**
 * `at`: when the tab was opened (epoch ms). `target`: the workspace folder it was opened in.
 * `landed`: claude.ai sends an artifact's address on to another one with a different id; that id, once seen.
 */
export type OpenTab = { page: string; target: string; url: string; at: number; landed?: string }

export const MAX_OPEN_TABS = 100

const samePath = (a: string, b: string): boolean => {
  const n = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  return n(a) === n(b)
}

/** Storage value -> tabs (anything malformed is dropped). */
export function asOpenTabs(v: unknown): OpenTab[] {
  if (!Array.isArray(v)) return []
  return v
    .filter(
      (t): t is OpenTab =>
        !!t && typeof t === 'object' &&
        typeof t.page === 'string' && /^[A-Za-z0-9-]{1,100}$/.test(t.page) &&
        typeof t.target === 'string' && typeof t.url === 'string' && typeof t.at === 'number' &&
        (t.landed === undefined || typeof t.landed === 'string')
    )
    .slice(-MAX_OPEN_TABS)
}

export function addTab(tabs: OpenTab[], tab: OpenTab): OpenTab[] {
  return [...tabs.filter((t) => t.page !== tab.page), tab].slice(-MAX_OPEN_TABS)
}

export function latestTab(tabs: OpenTab[], target: string): OpenTab | undefined {
  return tabs.filter((t) => samePath(t.target, target)).pop()
}

/** The tab already showing `url` in `target`, unless the item changed after that tab was opened. */
export function reusableTab(tabs: OpenTab[], target: string, url: string, changedAt: number): OpenTab | undefined {
  return tabs.filter((t) => samePath(t.target, target) && t.url === url && t.at >= changedAt).pop()
}

const CLAUDE_SLUG = /^https:\/\/claude\.ai\/(?:code\/)?artifact\/([^/?#]+)/

const slugOf = (url: string): string | undefined => CLAUDE_SLUG.exec(url)?.[1]

/** Tabs with the id claude.ai sent them on to filled in, from where they are now; the same array when nothing is new. */
export function learnLanded(tabs: OpenTab[], now: { browserPageId: string; url: string }[]): OpenTab[] {
  let changed = false
  const next = tabs.map((t) => {
    const from = slugOf(t.url)
    if (!from || t.landed) return t
    const to = slugOf(now.find((n) => n.browserPageId === t.page)?.url ?? '')
    if (!to || to === from) return t
    changed = true
    return { ...t, landed: to }
  })
  return changed ? next : tabs
}

/** Whether a tab now at `current` still shows what it was opened for. */
export function stillShows(current: string, tab: OpenTab): boolean {
  const from = slugOf(tab.url)
  if (from) {
    const to = slugOf(current)
    return !!to && (to === from || !tab.landed || to === tab.landed)
  }
  const bare = (u: string): string => u.replace(/#.*$/, '').replace(/\/$/, '').toLowerCase()
  return bare(current) === bare(tab.url)
}
