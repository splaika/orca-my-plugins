// The section drawings shipped in assets/sections/, and how an installed copy is told apart.
import { assert, test } from 'orca/testing'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { sectionColor } from '../markdown/sections'
import { isInstalledCopy, predrawn, SECTIONS_FOLDER } from './cache'
import { sectionDrawings } from './sections-ahead'

const PLUGIN_ROOT = fileURLToPath(new URL('../../', import.meta.url))

/**
 * A PNG's header and its pixel rows, inflated. The same pixels can compress to other bytes,
 * since zlib's output depends on the build and the machine, so the drawings are compared by
 * these and not by their bytes.
 */
function image(png: Buffer): Buffer {
  const parts: Buffer[] = []
  let header: Buffer = Buffer.alloc(0)
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at)
    const type = png.toString('latin1', at + 4, at + 8)
    const data = png.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR') header = data
    if (type === 'IDAT') parts.push(data)
    at += length + 12
  }
  return Buffer.concat([header, inflateSync(Buffer.concat(parts))])
}

test('assets/sections holds exactly what the code draws: run assets/draw-sections.mjs when it does not', () => {
  const drawings = sectionDrawings()
  assert.deepEqual(readdirSync(join(PLUGIN_ROOT, SECTIONS_FOLDER)).sort(), drawings.map((drawing) => drawing.file.slice(SECTIONS_FOLDER.length + 1)).sort())
  for (const { file, png } of drawings) assert.ok(image(readFileSync(join(PLUGIN_ROOT, file))).equals(image(png)), file)
})
test('finds the drawing of a section color drawn ahead, and none for another color', () => {
  assert.equal(predrawn('rule', sectionColor(0, 'dark')), `${SECTIONS_FOLDER}/rule-${sectionColor(0, 'dark').slice(1)}.png`)
  assert.equal(predrawn('swatch', sectionColor(24, 'light').toUpperCase()), `${SECTIONS_FOLDER}/swatch-${sectionColor(24, 'light').slice(1)}.png`)
  assert.equal(predrawn('rule', '#123456'), null)
})

test('an installed copy is a folder named by a 64-digit hash', () => {
  const hash = 'a'.repeat(64)
  assert.ok(isInstalledCopy(`/home/x/.orca/plugins/moilolon.notes/${hash}/`))
  assert.ok(isInstalledCopy(`C:\\Users\\x\\AppData\\Roaming\\orca\\plugins\\moilolon.notes\\${hash}\\`))
  assert.ok(!isInstalledCopy('/home/x/code/orca-obsidian-notes/'))
  assert.ok(!isInstalledCopy(`/home/x/${hash.slice(1)}/`))
})

test('run from an installed copy, the worker writes nothing and serves the section lines drawn ahead', async () => {
  const { cpSync, mkdtempSync, rmSync, mkdirSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { mockHost, mountWorker } = await import('orca/testing')
  const base = mkdtempSync(join(tmpdir(), 'installed-'))
  const copy = join(base, 'f'.repeat(64))
  const vault = mkdtempSync(join(tmpdir(), 'vault-'))
  try {
    cpSync(join(PLUGIN_ROOT, 'src'), join(copy, 'src'), { recursive: true })
    cpSync(join(PLUGIN_ROOT, SECTIONS_FOLDER), join(copy, SECTIONS_FOLDER), { recursive: true })
    mkdirSync(join(vault, 'img'))
    writeFileSync(join(vault, 'img', 'pic.png'), 'png bytes')
    writeFileSync(join(vault, 'Note.md'), '# Note\n')
    const before = readdirSync(copy).sort()
    // The copy's modules import each other with no extension, as Orca loads them.
    const { registerHooks } = await import('node:module')
    registerHooks({
      resolve(specifier, context, next) {
        if (specifier.startsWith('.') && !/\.\w+$/.test(specifier) && context.parentURL?.includes('f'.repeat(64))) return next(`${specifier}.ts`, context)
        return next(specifier, context)
      },
    })
    const main = await import(pathToFileURL(join(copy, 'src', 'worker', 'worker.ts')).href)
    const worker = await mountWorker(main, { host: mockHost({ storage: { vaults: [vault] } }) })
    try {
      assert.deepEqual(await worker.request('notes.image', { vault, target: 'pic.png' }), { src: null })
      assert.equal((await worker.request('notes.diagram', { code: 'flowchart TD\nA --> B', scheme: 'dark' })).src, null)
      assert.equal((await worker.request('notes.badges', { items: [{ alt: 'MIT', url: 'https://img.shields.io/badge/license-MIT-blue' }] })).src, null)
      const color = sectionColor(0, 'light')
      const rules = await worker.request('notes.rules', { colors: [color, '#123456'] })
      assert.deepEqual(rules.srcs, [`${SECTIONS_FOLDER}/rule-${color.slice(1)}.png`, null])
      assert.deepEqual((await worker.request('notes.swatches', { colors: [color] })).srcs, [`${SECTIONS_FOLDER}/swatch-${color.slice(1)}.png`])
    } finally {
      await worker.deactivate()
    }
    assert.deepEqual(readdirSync(copy).sort(), before)
  } finally {
    rmSync(base, { recursive: true, force: true })
    rmSync(vault, { recursive: true, force: true })
  }
})
