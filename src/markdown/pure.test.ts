import { assert, test } from 'orca/testing'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = fileURLToPath(new URL('.', import.meta.url))

test('imports only the files beside it, so the panel can load every module', () => {
  const modules = readdirSync(HERE).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  assert.ok(modules.length > 1, modules.join(' '))
  for (const name of modules) {
    const imported = [...readFileSync(join(HERE, name), 'utf8').matchAll(/\bfrom '([^']+)'/g)].map((match) => match[1])
    assert.deepEqual(imported.filter((from) => !/^\.\/[\w-]+$/.test(from)), [], name)
  }
})
