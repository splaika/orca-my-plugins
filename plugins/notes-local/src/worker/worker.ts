/**
 * The worker answers the panel: each request of src/protocol.ts has its handler here.
 *
 * The handlers use what the modules beside it read. It writes nothing to a vault: the only writes
 * are the vault list, in the plugin's own storage, and the pictures of its `cache/` folder. Every
 * disk read is asynchronous, so a long search never holds up the panel's other requests.
 *
 * @module
 */
import { realpath, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { badgeOf, badgesScene } from './badges'
import { cachedImage, cachedScene, predrawn } from './cache'
import { pickFolder } from './folder-picker'
import { flowchartScene } from './mermaid'
import { backlinks, forgetLinks, readNote, searchVault, vaultTags } from './notes'
import { openFile, openUrl } from './open'
import { measure, ruleScene, swatchScene } from './scenes'
import { isInside, isRunnable, noteTitle, obsidianUrl, resolveAttachment, resolveWikilink, toKey } from './vault'
import { forget, forgetAll, MAX_TREE_ENTRIES, vaultIndex } from './vault-index'
import { invalid, knownVault, noteInVault, sameFolder, storedVaults, VAULTS_KEY } from './vault-list'

/** Where the pictures are written: the tests look there. */
export { CACHE_DIR } from './cache'

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('vaults.list', async () => ({ vaults: await storedVaults(orca) }))

  /** Stores a folder as a vault, once; answers the list and the folder as it was stored. */
  async function addVault(path: string): Promise<{ vaults: string[]; added: string }> {
    const folder = resolve(path.trim().replace(/^"|"$/g, ''))
    const isFolder = await stat(folder).then((s) => s.isDirectory(), () => false)
    if (!isFolder) throw invalid('not_a_folder')
    const vaults = await storedVaults(orca)
    const known = vaults.find((v) => sameFolder(v, folder))
    if (!known) vaults.push(folder)
    await orca.storage.set(VAULTS_KEY, vaults)
    return { vaults, added: known || folder }
  }

  orca.panels.handle('vaults.add', async ({ path }) => addVault(path))

  orca.panels.handle('vaults.pick', async () => {
    const picked = await pickFolder()
    return picked ? addVault(picked) : { vaults: await storedVaults(orca), added: null }
  })

  orca.panels.handle('vaults.remove', async ({ path }) => {
    const vaults = (await storedVaults(orca)).filter((v) => !sameFolder(v, path))
    await orca.storage.set(VAULTS_KEY, vaults)
    forget(resolve(path))
    return { vaults }
  })

  orca.panels.handle('notes.tree', async ({ vault, refresh }) => {
    const { index } = await vaultIndex(orca, vault, refresh === true)
    return { items: index.items, truncated: index.truncated, limit: MAX_TREE_ENTRIES }
  })

  orca.panels.handle('notes.read', async ({ vault, path }) => {
    const { root } = await knownVault(orca, vault)
    const file = await noteInVault(root, path)
    return { path: toKey(root, file), title: noteTitle(file.split(/[\\/]/).pop() || path), text: await readNote(file) }
  })

  orca.panels.handle('notes.search', async ({ vault, query }) => {
    const { root, index } = await vaultIndex(orca, vault)
    return searchVault(root, index.notes, query)
  })

  orca.panels.handle('notes.tags', async ({ vault }) => {
    const { root, index } = await vaultIndex(orca, vault)
    return { tags: await vaultTags(root, index) }
  })

  orca.panels.handle('notes.resolve', async ({ vault, targets }) => {
    const { index } = await vaultIndex(orca, vault)
    return { paths: targets.map((target) => resolveWikilink(index.notes, target)) }
  })

  orca.panels.handle('notes.backlinks', async ({ vault, path }) => {
    const { root, index } = await vaultIndex(orca, vault)
    return { results: await backlinks(root, index.notes, path) }
  })

  orca.panels.handle('notes.image', async ({ vault, target }) => {
    const { root, index } = await vaultIndex(orca, vault)
    const key = resolveAttachment(index.images, target)
    return { src: key ? await cachedImage(root, key) : null }
  })

  orca.panels.handle('notes.diagram', async ({ code, scheme }) => {
    const scene = flowchartScene(code, scheme === 'light' ? 'light' : 'dark', (text, size) => measure(text, size))
    return scene ? cachedScene(scene) : { src: null, width: 0 }
  })

  orca.panels.handle('notes.badges', async ({ items, centre }) => cachedScene(badgesScene(items.map((item) => badgeOf(item.alt, item.url)), measure, centre === true)))

  orca.panels.handle('notes.rules', async ({ colors }) => ({
    srcs: await Promise.all(colors.map(async (color) => (/^#[0-9a-f]{6}$/i.test(color) ? predrawn('rule', color) ?? (await cachedScene(ruleScene(color.toLowerCase()))).src : null)))
  }))

  orca.panels.handle('notes.swatches', async ({ colors }) => ({
    srcs: await Promise.all(colors.map(async (color) => (/^#[0-9a-f]{6}$/i.test(color) ? predrawn('swatch', color) ?? (await cachedScene(swatchScene(color.toLowerCase()))).src : null)))
  }))

  orca.panels.handle('notes.resolveFiles', async ({ vault, targets }) => {
    const { index } = await vaultIndex(orca, vault)
    return { paths: targets.map((target) => resolveAttachment(index.files, target)) }
  })

  orca.panels.handle('notes.openFile', async ({ vault, path }) => {
    const { root, index } = await vaultIndex(orca, vault)
    const key = index.files.find((file) => file.toLowerCase() === path.toLowerCase())
    if (!key) throw invalid('file_missing')
    if (isRunnable(key)) throw invalid('file_not_openable')
    const file = resolve(root, key)
    let real: string
    try {
      real = await realpath(file)
    } catch {
      throw invalid('file_missing')
    }
    if (!isInside(await realpath(root), real)) throw invalid('file_missing')
    openFile(real)
    return { opened: true }
  })

  orca.panels.handle('notes.openInObsidian', async ({ vault, path }) => {
    const { root } = await knownVault(orca, vault)
    openUrl(obsidianUrl(await noteInVault(root, path)))
    return { opened: true }
  })
}

/** Stops every watcher before the worker goes. */
export function deactivate(): void {
  forgetAll()
  forgetLinks()
}
