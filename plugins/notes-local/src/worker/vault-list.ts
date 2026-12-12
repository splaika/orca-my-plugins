/**
 * The vaults the person added, in the plugin's own storage, and what the panel may reach in them.
 *
 * The panel reaches nothing outside an added vault.
 *
 * @module
 */
import { realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { isInside, isNote } from './vault'

export const VAULTS_KEY = 'vaults'

/** The message is a code the panel words in the person's language (src/panel/i18n.ts). */
export function invalid(code: string): Error {
  return Object.assign(new Error(code), { code: 'invalid_params' })
}

export function sameFolder(a: string, b: string): boolean {
  return resolve(a).toLowerCase() === resolve(b).toLowerCase()
}

export async function storedVaults(orca: OrcaWorkerApi): Promise<string[]> {
  const value = await orca.storage.get(VAULTS_KEY)
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}

/** A vault the person added, as a folder and as the list spells it: the panel reaches no other. */
export async function knownVault(orca: OrcaWorkerApi, vault: string): Promise<{ root: string; stored: string }> {
  const stored = (await storedVaults(orca)).find((v) => sameFolder(v, vault))
  if (!stored) throw invalid('not_a_vault')
  return { root: resolve(vault), stored }
}

/** A note inside the vault, after following any link on the way: a link out of it is refused. */
export async function noteInVault(root: string, path: string): Promise<string> {
  const file = resolve(root, path)
  if (!isInside(root, file) || !isNote(file)) throw invalid('not_a_note')
  let real: string
  try {
    real = await realpath(file)
  } catch {
    throw invalid('note_missing')
  }
  if (!isInside(await realpath(root), real)) throw invalid('not_a_note')
  return file
}
