// Minimal ZIP reader built on the browser's DecompressionStream, so the plugin ships no library.

type Entry = { method: number; compressed: number; offset: number }

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export class Zip {
  private view: DataView
  private entries = new Map<string, Entry>()
  private cache = new Map<string, Promise<Uint8Array>>()

  constructor(private data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength)
    let eocd = -1
    for (let i = data.length - 22; i >= 0 && i >= data.length - 66000; i--) {
      if (this.view.getUint32(i, true) === 0x06054b50) {
        eocd = i
        break
      }
    }
    if (eocd < 0) throw new Error('ZIP形式として読めません（パスワード保護、または破損の可能性があります）')
    const count = this.view.getUint16(eocd + 10, true)
    let p = this.view.getUint32(eocd + 16, true)
    const names = new TextDecoder()
    for (let i = 0; i < count; i++) {
      if (this.view.getUint32(p, true) !== 0x02014b50) break
      const method = this.view.getUint16(p + 10, true)
      const compressed = this.view.getUint32(p + 20, true)
      const nameLen = this.view.getUint16(p + 28, true)
      const extraLen = this.view.getUint16(p + 30, true)
      const commentLen = this.view.getUint16(p + 32, true)
      const offset = this.view.getUint32(p + 42, true)
      const name = names.decode(data.subarray(p + 46, p + 46 + nameLen))
      this.entries.set(name, { method, compressed, offset })
      p += 46 + nameLen + extraLen + commentLen
    }
  }

  has(name: string): boolean {
    return this.entries.has(name)
  }

  list(): string[] {
    return [...this.entries.keys()]
  }

  bytes(name: string): Promise<Uint8Array> {
    let hit = this.cache.get(name)
    if (!hit) {
      hit = this.read(name)
      this.cache.set(name, hit)
    }
    return hit
  }

  private async read(name: string): Promise<Uint8Array> {
    const e = this.entries.get(name)
    if (!e) throw new Error(`missing part: ${name}`)
    const nameLen = this.view.getUint16(e.offset + 26, true)
    const extraLen = this.view.getUint16(e.offset + 28, true)
    const start = e.offset + 30 + nameLen + extraLen
    const raw = this.data.subarray(start, start + e.compressed)
    if (e.method === 0) return raw
    if (e.method === 8) return inflate(raw)
    throw new Error(`unsupported compression ${e.method}`)
  }

  async text(name: string): Promise<string> {
    return new TextDecoder().decode(await this.bytes(name))
  }
}
