// Chat visuals on disk that no Claude transcript points to (made in a chat by another agent, or a
// transcript that is gone). Only `<chat-scratch>/<chatId>/<file>.html`, never deeper (node_modules etc.).
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Item } from './types.ts'

const CHAT_ID = /^[0-9a-f]{8,64}$/i
const FILE_RE = /^[A-Za-z0-9._-]+\.html$/

/** `<APPDATA>/orca/chat-scratch` on Windows, else Orca's userData equivalents. */
export function chatScratchDir(home: string, platform: string, env: Record<string, string | undefined>): string {
  if (platform === 'win32') {
    const appData = env.APPDATA || path.win32.join(home, 'AppData', 'Roaming')
    return path.win32.join(appData, 'orca', 'chat-scratch')
  }
  if (platform === 'darwin') return path.posix.join(home, 'Library', 'Application Support', 'orca', 'chat-scratch')
  return path.posix.join(env.XDG_CONFIG_HOME || path.posix.join(home, '.config'), 'orca', 'chat-scratch')
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** Decodes the HTML entities a <title> may hold (&amp; &#12354; &#x3042; ...). */
export function decodeEntities(t: string): string {
  return t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all
    }
    return NAMED[e.toLowerCase()] ?? all
  })
}

function titleOf(file: string): string | null {
  let fd: number | null = null
  try {
    fd = fs.openSync(file, 'r')
    const buf = Buffer.alloc(8192)
    const n = fs.readSync(fd, buf, 0, buf.length, 0)
    const m = /<title[^>]*>([^<]{1,200})<\/title>/i.exec(buf.subarray(0, n).toString('utf8'))
    const t = m?.[1] ? decodeEntities(m[1]).replace(/\s+/g, ' ').trim() : ''
    return t || null
  } catch {
    return null
  } finally {
    if (fd !== null) fs.closeSync(fd)
  }
}

/** Visual items for HTML files under `scratchDir` whose key is not in `known`. Never throws. */
export async function findOrphanVisuals(scratchDir: string, known: Set<string>, log?: (m: string) => void): Promise<Item[]> {
  const out: Item[] = []
  let chats: fs.Dirent[]
  try {
    chats = await fs.promises.readdir(scratchDir, { withFileTypes: true })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') log?.(`orphans: cannot read ${scratchDir}: ${String(e)}`)
    return out
  }
  for (const c of chats) {
    if (!c.isDirectory() || !CHAT_ID.test(c.name)) continue
    let files: fs.Dirent[]
    try {
      files = await fs.promises.readdir(path.join(scratchDir, c.name), { withFileTypes: true })
    } catch {
      continue
    }
    for (const f of files) {
      if (!f.isFile() || !FILE_RE.test(f.name)) continue
      const key = `visual:${c.name}/${f.name}`
      if (known.has(key)) continue
      const filePath = path.join(scratchDir, c.name, f.name)
      let at: number
      try {
        at = (await fs.promises.stat(filePath)).mtimeMs
      } catch {
        continue
      }
      out.push({
        key,
        kind: 'visual',
        url: pathToFileURL(filePath).href,
        filePath,
        title: titleOf(filePath) ?? f.name.replace(/\.html$/i, ''),
        firstSeenAt: at,
        updatedAt: at,
        publishCount: 1,
        versions: [],
        sessionIds: [],
        lastCwd: '',
        orphan: true
      })
    }
  }
  return out
}
