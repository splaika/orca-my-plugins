// Runs the worker's file reading against a temporary file, never the real health data.
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { readDashboard, statDashboard } from './worker'

test('reads the dashboard file and its modified time', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hd-'))
  const file = join(dir, 'dashboard.html')
  writeFileSync(file, '<p>ok</p>')
  const got = await readDashboard(file)
  assert.equal(got.html, '<p>ok</p>')
  assert.equal(typeof got.mtimeMs, 'number')
  assert.equal((await statDashboard(file)).mtimeMs, got.mtimeMs)
  rmSync(dir, { recursive: true, force: true })
})

test('reports a missing file instead of throwing', async () => {
  const got = await readDashboard(join(tmpdir(), 'no-such-dir-hd', 'dashboard.html'))
  assert.equal(got.html, null)
  assert.equal(got.mtimeMs, null)
  assert.ok(got.error)
})
