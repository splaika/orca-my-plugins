// Draws the section lines and swatches of the first section colors of each theme into
// assets/sections/, with the plugin's own drawing code: an installed copy cannot write its
// drawings (src/worker/cache.ts), so it ships these. Run it again when sectionColor,
// ruleScene or swatchScene change: a test of src/worker/ fails until then.
//   node assets/draw-sections.mjs
import { registerHooks } from 'node:module'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// The plugin's modules import each other with no extension, as Orca loads them.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context)
    } catch (error) {
      if (specifier.startsWith('.') && !/\.\w+$/.test(specifier)) return next(`${specifier}.ts`, context)
      throw error
    }
  },
})

const { SECTION_COUNT, sectionDrawings } = await import('../src/worker/sections-ahead.ts')
const out = fileURLToPath(new URL('./sections/', import.meta.url))
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
for (const { file, png } of sectionDrawings()) writeFileSync(new URL(file, new URL('../', import.meta.url)), png)
console.log(`${readdirSync(out).length} files for ${SECTION_COUNT} sections per theme in assets/sections/`)
