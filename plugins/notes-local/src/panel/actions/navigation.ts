/**
 * Which view is shown, and the trail of where the person has been.
 *
 * @module
 */
import { read, set } from 'orca'
import { expanded, note, steps, stepsAt, view, type View } from '../state'

/** The trail keeps this many steps: the oldest go first. */
const MAX_STEPS = 50
export const NOTE_STEP = 'note:'

/** Adds a step to the trail, dropping what was ahead, as a browser does on a new page; the step shown again adds nothing. */
export function recordStep(step: string): void {
  if (read(steps)[read(stepsAt)] === step) return
  const next = [...read(steps).slice(0, read(stepsAt) + 1), step].slice(-MAX_STEPS)
  set(steps, next)
  set(stepsAt, next.length - 1)
}

/** Shows a view, and adds it to the trail: the open note when it is the reading view. */
export function showView(next: View): void {
  set(view, next)
  const open = read(note)
  if (next !== 'reading') recordStep(next)
  else if (open) recordStep(NOTE_STEP + open.path)
}

export function toggleView(next: View): void {
  showView(read(view) === next && read(note) ? 'reading' : next)
}

/** Shows the notes tree opened down to a folder (`''`, the vault itself, leaves it as it was). */
export function showInTree(path: string): void {
  const parts = path ? path.split('/') : []
  const ancestors = parts.map((_part, index) => parts.slice(0, index + 1).join('/'))
  set(expanded, [...new Set([...read(expanded), ...ancestors])])
  showView('notes')
}
