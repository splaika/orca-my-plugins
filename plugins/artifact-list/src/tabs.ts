// The browser tabs this plugin opened, so a second click goes back to the tab instead of loading the
// page again. Pure helpers; the worker keeps the list in the plugin's storage.

/**
 * `at`: when the tab was opened (epoch ms). `target`: the workspace folder it was opened in.
 * `landed`: claude.ai sends an artifact's address on to another one with a different id; that id, seen right
 * after the tab opened (later the owner may have gone on to another artifact in it).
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

/** The tabs with `page`'s redirected id filled in from where it is right after it opened; the same array when there is none. */
export function learnLanded(tabs: OpenTab[], page: string, url: string): OpenTab[] {
  const tab = tabs.find((t) => t.page === page)
  const from = tab && slugOf(tab.url)
  const to = slugOf(url)
  if (!tab || !from || !to || to === from) return tabs
  return tabs.map((t) => (t === tab ? { ...t, landed: to } : t))
}

/**
 * The tab that was just opened for `url`, found in a tab list: one we do not know yet, at that address, or
 * the active one when claude.ai already sent it on to another id.
 */
export function newTabOf(url: string, now: { browserPageId: string; url: string; active?: unknown }[], known: OpenTab[]): string | undefined {
  const fresh = now.filter((n) => !known.some((k) => k.page === n.browserPageId))
  const at = { page: '', target: '', url, at: 0 }
  const found =
    fresh.filter((n) => stillShows(n.url, at)).pop() ?? (slugOf(url) ? fresh.find((n) => n.active === true && slugOf(n.url)) : undefined)
  return found?.browserPageId
}

/** Whether a tab now at `current` still shows what it was opened for. */
export function stillShows(current: string, tab: OpenTab): boolean {
  const from = slugOf(tab.url)
  if (from) {
    const to = slugOf(current)
    return to === from || (!!to && to === tab.landed)
  }
  if (!tab.url.startsWith('file:')) return current === tab.url
  const bare = (u: string): string => u.replace(/#.*$/, '').toLowerCase()
  return bare(current) === bare(tab.url)
}
