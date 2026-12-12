import type { TreeItem } from 'orca'
import { assert, test } from 'orca/testing'
import { TREE_ROWS, visibleTree } from './notes'

const notes = (folder: string, count: number): TreeItem[] => Array.from({ length: count }, (_unused, index) => ({ key: `${folder}/${index}.md`, label: String(index) }))
const folder = (key: string, children: TreeItem[]): TreeItem => ({ key, label: key, icon: 'folder', children })

/** Every row the Tree is given, at every level. */
const rows = (items: readonly TreeItem[]): number => items.reduce((sum, item) => sum + 1 + rows(item.children ?? []), 0)

test('gives the Tree a closed folder as one row that loads its notes when it opens', () => {
  const drawn = visibleTree([folder('A', notes('A', 3)), { key: 'top.md', label: 'top' }], [])
  assert.deepEqual(drawn, { items: [{ key: 'A', label: 'A', icon: 'folder', hasChildren: true }, { key: 'top.md', label: 'top' }], open: [], full: false })
})

test('opens the folders asked for, nested ones too, and nothing under a closed one', () => {
  const tree = [folder('A', [folder('A/B', notes('A/B', 2)), ...notes('A', 2)]), folder('C', [folder('C/D', notes('C/D', 2))])]
  const drawn = visibleTree(tree, ['A', 'A/B', 'C/D'])
  assert.deepEqual(drawn.open, ['A', 'A/B'])
  assert.equal(rows(drawn.items), 7)
  assert.equal(drawn.full, false)
})

test('stays under the rows Orca draws, keeping every row of a level before a folder of it opens', () => {
  const tree = ['A', 'B', 'C'].map((key) => folder(key, notes(key, 1500)))
  const drawn = visibleTree(tree, ['A', 'B', 'C'])
  assert.deepEqual(drawn.open, ['A'])
  assert.deepEqual(drawn.items.map((item) => item.key), ['A', 'B', 'C'])
  assert.equal(rows(drawn.items), 1503)
  assert.equal(drawn.full, true)
  const flat = visibleTree(notes('root', TREE_ROWS + 5), [])
  assert.equal(flat.items.length, TREE_ROWS)
  assert.equal(flat.full, true)
})
