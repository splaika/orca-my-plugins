// Removing one chat visual's HTML file: only `<chat-scratch>/<chatId>/<file>.html`, never a folder.
// Windows: the Recycle Bin (so it can be put back). Elsewhere: the file is deleted.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { Item } from './types.ts'

const CHAT_ID = /^[0-9a-f]{8,64}$/i
const FILE_RE = /^[A-Za-z0-9._-]+\.html$/

const norm = (p: string, win: boolean): string => {
  const r = (win ? path.win32 : path.posix).resolve(p)
  return win ? r.toLowerCase() : r
}

/**
 * The file this item may delete, or why not. The path must be exactly
 * `<scratchDir>/<chatId>/<name>.html` and match the item's key `visual:<chatId>/<name>.html`.
 */
export function deletableFile(item: Item, scratchDir: string, platform: string): { file: string } | { reason: string } {
  if (item.kind !== 'visual') return { reason: 'ファイルを消せるのはチャットの図だけです' }
  const file = item.filePath
  if (!file) return { reason: 'ファイルの場所がわかりません' }
  const win = platform === 'win32'
  const p = win ? path.win32 : path.posix
  const name = p.basename(file)
  const chatDir = p.dirname(file)
  const chatId = p.basename(chatDir)
  if (!FILE_RE.test(name) || !CHAT_ID.test(chatId)) return { reason: 'チャットの作業フォルダの HTML ファイルではありません' }
  if (norm(p.dirname(chatDir), win) !== norm(scratchDir, win)) return { reason: 'チャットの作業フォルダの外にあるファイルは消しません' }
  if (item.key !== `visual:${chatId}/${name}`) return { reason: '一覧の項目とファイルが合いません' }
  return { file }
}

/** Fails unless `file` is a plain file (not a folder or link). */
export async function assertPlainFile(file: string): Promise<void> {
  const st = await fs.promises.lstat(file)
  if (!st.isFile() || st.isSymbolicLink()) throw new Error('ふつうのファイルではありません')
}

export type Trasher = (file: string) => Promise<{ recycled: boolean }>

/**
 * Windows: Microsoft.VisualBasic's FileSystem.DeleteFile with SendToRecycleBin, via PowerShell.
 * The path goes in an environment variable, never into the command text. Other systems: unlink.
 */
export const defaultTrasher: Trasher = async (file) => {
  if (process.platform !== 'win32') {
    await fs.promises.unlink(file)
    return { recycled: false }
  }
  const script =
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName Microsoft.VisualBasic; " +
    '[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:ARTIFACT_LIST_TARGET, ' +
    "[Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs, [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin)"
  await new Promise<void>((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, shell: false, timeout: 30_000, env: { ...process.env, ARTIFACT_LIST_TARGET: file } },
      (err, _out, stderr) => (err ? reject(new Error(String(stderr || err.message).trim().slice(0, 300))) : resolve())
    )
  })
  if (fs.existsSync(file)) throw new Error('ごみ箱へ移せませんでした（ファイルが残っています）')
  return { recycled: true }
}
