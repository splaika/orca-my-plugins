/**
 * The section drawings shipped with the plugin: what `assets/draw-sections.mjs` writes and a
 * test compares with `assets/sections/`.
 *
 * An installed copy cannot write its drawings (`cache.ts`), so the lines of the first section
 * colors of each theme are drawn ahead.
 *
 * @module
 */
import { sectionColor } from '../markdown/sections'
import { SECTIONS_FOLDER } from './cache'
import { renderPng } from './raster'
import { ruleScene, swatchScene } from './scenes'

/** Sections per theme drawn ahead; past them, an installed copy draws a section with no line. */
export const SECTION_COUNT = 25

/** Each drawing's file, relative to the plugin, and its PNG bytes. */
export function sectionDrawings(): { file: string; png: Buffer }[] {
  const colors = new Set<string>()
  for (const scheme of ['light', 'dark'] as const) for (let index = 0; index < SECTION_COUNT; index++) colors.add(sectionColor(index, scheme))
  return [...colors].flatMap((color) => [
    { file: `${SECTIONS_FOLDER}/rule-${color.slice(1)}.png`, png: renderPng(ruleScene(color), null) },
    { file: `${SECTIONS_FOLDER}/swatch-${color.slice(1)}.png`, png: renderPng(swatchScene(color), null) },
  ])
}
