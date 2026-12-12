/**
 * The plugin's `cache/` folder: the vault's images copied there and the drawings written there.
 *
 * Orca's Image shows only files of the plugin. An installed copy writes nothing: Orca checks
 * its folder against its hash each time the panel mounts, and refuses the panel once a file
 * was added. There the section lines come drawn ahead (`assets/sections/`), and the rest shows
 * as text.
 *
 * @module
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, realpath, rename, stat, unlink, utimes, writeFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { systemFonts } from './font'
import { renderPng, type Scene } from './raster'
import { isInside } from './vault'

/** Larger images are not copied: the panel shows their name instead. */
const MAX_IMAGE_BYTES = 10 * 1024 * 1024
/** Past this size the cache drops the images used longest ago. */
const MAX_CACHE_BYTES = 200 * 1024 * 1024
/**
 * A cached image is marked used again only after this long. Run from a development folder,
 * Orca reloads the plugin on any write to it: marking the image on every view reloaded the
 * panel, which asked for the image again, in a loop.
 */
const CACHE_TOUCH_AFTER_MS = 24 * 60 * 60 * 1000

/**
 * Orca's `Image` shows only files of the plugin, so the worker copies the vault's images into
 * this folder of the plugin, as Orca installed it, and the panel names them relative to it.
 */
const CACHE_FOLDER = 'cache'
const PLUGIN_ROOT = fileURLToPath(new URL('../../', import.meta.url))
export const CACHE_DIR = join(PLUGIN_ROOT, CACHE_FOLDER)

/**
 * An installed copy: Orca names its folder by the 64-digit hash of its files. Split by both
 * separators: `basename` only knows the system's, and a Windows path would not split on Linux.
 */
export function isInstalledCopy(root: string): boolean {
  return /^[0-9a-f]{64}$/i.test(root.split(/[\\/]+/).filter(Boolean).pop() ?? '')
}
const INSTALLED = isInstalledCopy(PLUGIN_ROOT)

/** The section drawings shipped with the plugin, by kind and color. */
export const SECTIONS_FOLDER = 'assets/sections'

/**
 * A section line or swatch drawn ahead into `assets/sections/`, or null when that color was
 * not: `assets/draw-sections.mjs` draws the first section colors of each theme.
 */
export function predrawn(kind: 'rule' | 'swatch', color: string): string | null {
  const file = `${SECTIONS_FOLDER}/${kind}-${color.slice(1).toLowerCase()}.png`
  return existsSync(join(PLUGIN_ROOT, file)) ? file : null
}

/**
 * The vault image as a file of the plugin: `cache/<hash>.<ext>`, named by the file and its
 * version, so an unchanged image is copied once and a changed one gets a new name.
 */
export async function cachedImage(root: string, key: string): Promise<string | null> {
  if (INSTALLED) return null
  const file = resolve(root, key)
  let real: string
  try {
    real = await realpath(file)
  } catch {
    return null
  }
  if (!isInside(await realpath(root), real)) return null
  const { size, mtimeMs } = await stat(real)
  if (size > MAX_IMAGE_BYTES || !SHOWN_IMAGE.test(real)) return null
  const name = `${createHash('sha1').update(`${real}\n${mtimeMs}\n${size}`).digest('hex').slice(0, 24)}${extname(real).toLowerCase()}`
  const target = join(CACHE_DIR, name)
  try {
    // Already copied: mark it used, so the cache keeps it over older ones, but at most once a day.
    const used = (await stat(target)).mtimeMs
    if (Date.now() - used > CACHE_TOUCH_AFTER_MS) await utimes(target, new Date(), new Date())
  } catch {
    await mkdir(CACHE_DIR, { recursive: true })
    // Copied under a temporary name first: the panel never sees half a file.
    const partial = `${target}.${process.pid}.part`
    await copyFile(real, partial)
    await rename(partial, target)
    void pruneCache()
  }
  return `${CACHE_FOLDER}/${name}`
}

/** The formats Orca's Image shows: a GIF, SVG or other image of the vault is named instead. */
const SHOWN_IMAGE = /\.(png|jpe?g|webp)$/i

/** Bumped when the drawing changes, so the cache draws again what it drew before. */
const DRAWING_VERSION = 1

/**
 * A scene as a PNG file of the plugin, `cache/<hash>.png`, named by what it draws: drawn and
 * written once, so seeing it again writes nothing. `width` is its size in CSS pixels.
 */
export async function cachedScene(scene: Scene): Promise<{ src: string | null; width: number }> {
  if (INSTALLED) return { src: null, width: scene.width }
  const fonts = systemFonts()
  // Shapes alone need no font; text with no font to draw it is not worth a picture.
  if (!fonts && scene.shapes.some((shape) => shape.kind === 'text')) return { src: null, width: scene.width }
  const name = `${createHash('sha1').update(`${DRAWING_VERSION}\n${JSON.stringify(scene)}`).digest('hex').slice(0, 24)}.png`
  const target = join(CACHE_DIR, name)
  try {
    const used = (await stat(target)).mtimeMs
    if (Date.now() - used > CACHE_TOUCH_AFTER_MS) await utimes(target, new Date(), new Date())
  } catch {
    await mkdir(CACHE_DIR, { recursive: true })
    const partial = `${target}.${process.pid}.part`
    await writeFile(partial, renderPng(scene, fonts))
    await rename(partial, target)
    void pruneCache()
  }
  return { src: `${CACHE_FOLDER}/${name}`, width: scene.width }
}

/** Drops the images used longest ago until the cache is under MAX_CACHE_BYTES. */
async function pruneCache(): Promise<void> {
  try {
    const files = await Promise.all(
      (await readdir(CACHE_DIR)).map(async (name) => {
        const { size, mtimeMs } = await stat(join(CACHE_DIR, name))
        return { name, size, mtimeMs }
      })
    )
    let total = files.reduce((sum, file) => sum + file.size, 0)
    for (const file of files.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
      if (total <= MAX_CACHE_BYTES) break
      await unlink(join(CACHE_DIR, file.name)).catch(() => undefined)
      total -= file.size
    }
  } catch {
    // No cache yet, or a file went while reading it: nothing to prune.
  }
}
