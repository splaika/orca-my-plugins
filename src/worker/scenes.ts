/**
 * The small drawings the worker makes itself: the line under a section, a pixel of its color.
 *
 * @module
 */
import { measureText, systemFonts } from './font'
import type { Scene } from './raster'

/** The corner of Orca's `md` radius, the one the section band has, in CSS pixels. */
const BAND_RADIUS = 8

/**
 * The line that closes a section's band, in the section's own color: the bottom edge of the
 * band itself, so it follows the band's round corners and sits flush with its sides. Solid at
 * the left and paler to the right.
 */
export function ruleScene(color: string): Scene {
  const width = 400
  const height = 3
  // The lowest `height` pixels of a box with round corners: each side follows the corner's arc.
  const arc = (centre: number, from: number, to: number): { x: number; y: number }[] =>
    Array.from({ length: 9 }, (_unused, i) => {
      const angle = from + ((to - from) * i) / 8
      return { x: centre + BAND_RADIUS * Math.cos(angle), y: height - BAND_RADIUS + BAND_RADIUS * Math.sin(angle) }
    })
  // The angle at which the corner's arc crosses the top of the line.
  const top = Math.asin((BAND_RADIUS - height) / BAND_RADIUS)
  const points = [...arc(width - BAND_RADIUS, top, Math.PI / 2), ...arc(BAND_RADIUS, Math.PI / 2, Math.PI - top)]
  return { width, height, shapes: [{ kind: 'polygon', points, fill: color, fade: 0.25 }] }
}

/**
 * One pixel of a color: the panel stretches it into the line under a subsection heading. The
 * line is as long as the heading's text by layout alone, so nothing here measures any text,
 * which could only be right for one font.
 */
export function swatchScene(color: string): Scene {
  return { width: 0.5, height: 0.5, shapes: [{ kind: 'rect', x: 0, y: 0, width: 0.5, height: 0.5, fill: color }] }
}

/** How wide the system font draws a text: the drawings measure with the font they draw with. */
export function measure(text: string, size: number, bold: boolean = false, spacing: number = 0): number {
  const fonts = systemFonts()
  // With no font nothing is drawn; a guess keeps the layout working.
  return fonts ? measureText(fonts, text, size, bold, spacing) : [...text].length * size * (0.55 + spacing / size)
}
