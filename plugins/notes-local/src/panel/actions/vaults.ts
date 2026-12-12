/**
 * The vault list, the vault in use and its tree; and the panel's start.
 *
 * @module
 */
import { plugin, read, set } from 'orca'
import { backlinks, errorText, expanded, imageSources, lastNote, newVault, note, problem, recent, results, steps, stepsAt, tree, treeLimit, truncated, vault, vaults, vaultsLoaded, vaultTags, view, type OpenNote } from '../state'
import { recordStep, showView } from './navigation'
import { openNote } from './note'

/** The folder dialog waits for the person: give it the longest wait Orca allows. */
const PICKER_TIMEOUT_MS = 120000
/**
 * The worker stops when idle and starts again on the next request, which can fail while the
 * computer wakes up: the vault list is asked again after these waits, the last one from then on.
 * Past them the error shows, and the panel keeps trying until the worker answers.
 */
const LIST_RETRY_DELAYS_MS = [500, 2000, 5000]

/**
 * The vault's tree. `quiet` keeps the tree on screen while it loads (a change on disk); a
 * failure puts back what was there, so the spinner never stays.
 */
async function loadTree(options: { refresh?: boolean; quiet?: boolean } = {}): Promise<void> {
  const before = read(tree)
  if (!options.quiet) set(tree, null)
  try {
    const answer = await plugin.request('notes.tree', { vault: read(vault), refresh: options.refresh === true })
    set(tree, answer.items)
    set(truncated, answer.truncated)
    set(treeLimit, answer.limit)
  } catch (error) {
    set(tree, before || [])
    throw error
  }
}

/** The vault changed on disk: the tree and the open note follow it without a spinner. */
export async function followDisk(): Promise<void> {
  set(vaultTags, null)
  // An image may have changed too: its copy gets a new name, so ask again.
  set(imageSources, {})
  await loadTree({ quiet: true })
  const open = read(note)
  if (!open) return
  try {
    await openNote(open.path, false)
  } catch {
    // Renamed or deleted: the panel keeps showing what it read last.
  }
}

export async function switchVault(path: string): Promise<void> {
  set(vault, path)
  set(note, null)
  set(lastNote, '')
  set(steps, [])
  set(stepsAt, -1)
  set(recent, [])
  set(vaultTags, null)
  set(expanded, [])
  set(results, null)
  set(backlinks, null)
  set(imageSources, {})
  set(tree, [])
  showView('notes')
  await loadTree()
}

export async function addVault(): Promise<void> {
  const path = read(newVault).trim()
  if (!path) return
  const answer = await plugin.request('vaults.add', { path })
  set(vaults, answer.vaults)
  set(newVault, '')
  await switchVault(answer.added)
}

export async function pickVault(): Promise<void> {
  const answer = await plugin.request('vaults.pick', undefined, { timeoutMs: PICKER_TIMEOUT_MS })
  set(vaults, answer.vaults)
  if (answer.added) await switchVault(answer.added)
}

export async function removeVault(path: string): Promise<void> {
  const answer = await plugin.request('vaults.remove', { path })
  set(vaults, answer.vaults)
  if (read(vault) !== path) return
  if (answer.vaults.length) return switchVault(answer.vaults[0])
  set(vault, '')
  set(tree, [])
  set(note, null)
  set(view, 'vaults')
}

/** Ends the wait before the next try at the vault list: the retry button. */
let tryNow: (() => void) | null = null
/** Aborted when the panel closes, so its tries stop with it. */
let panelSignal: AbortSignal | null = null

function waitBeforeRetry(ms: number): Promise<void> {
  return new Promise((done) => {
    const timer = setTimeout(done, ms)
    tryNow = () => {
      clearTimeout(timer)
      done()
    }
  })
}

/**
 * The vault list, asked again until the worker answers, so a worker starting up is never "no
 * vaults". Null when the panel closed first.
 */
async function listVaults(): Promise<string[] | null> {
  for (let attempt = 0; !panelSignal?.aborted; attempt++) {
    try {
      const { vaults: list } = await plugin.request('vaults.list')
      set(problem, '')
      return list
    } catch (error) {
      if (attempt >= LIST_RETRY_DELAYS_MS.length) set(problem, errorText(error))
      await waitBeforeRetry(LIST_RETRY_DELAYS_MS[Math.min(attempt, LIST_RETRY_DELAYS_MS.length - 1)])
      tryNow = null
    }
  }
  return null
}

/**
 * The vault list, the tree and the note open last time. Until the list arrives the panel shows
 * no vault page: while it cannot be read, the error and a button to try again at once.
 */
export async function start(): Promise<void> {
  const list = await listVaults()
  if (!list) return
  set(vaults, list)
  set(vaultsLoaded, true)
  if (!list.length) return set(view, 'vaults')
  if (!list.includes(read(vault))) set(vault, list[0])
  await loadTree()
  if (!read(lastNote)) return recordStep('notes')
  try {
    await openNote(read(lastNote))
  } catch {
    // Moved or deleted since: start from the tree, with no error for a note nobody asked for.
    set(lastNote, '')
    recordStep('notes')
  }
}

/** Reads the disk again, whatever the worker kept; the view stays where it is. */
export async function reload(open: OpenNote | null): Promise<void> {
  set(imageSources, {})
  await loadTree({ refresh: true })
  if (open) await openNote(open.path, read(view) === 'reading')
}

/** The panel's own signal: when it closes, the tries at the vault list stop. */
export function bindPanel(signal: AbortSignal): void {
  panelSignal = signal
  signal.addEventListener('abort', () => tryNow?.())
}

/** Tries the vault list again at once: the retry button. */
export function retryNow(): void {
  tryNow?.()
}
