import { assert, test } from 'orca/testing'
import { chunkMarkdown, utf8Length } from './chunks'

test('splits long Markdown at blank lines, never inside a code fence', () => {
  const paragraph = 'x'.repeat(40)
  const text = [paragraph, '', '```', paragraph, '', paragraph, '```', '', paragraph].join('\n')
  const chunks = chunkMarkdown(text, 50)
  assert.ok(chunks.length > 1)
  assert.equal(chunks.join('\n').replace(/\n+/g, '\n'), text.replace(/\n+/g, '\n'))
  assert.ok(chunks.some((chunk) => chunk.includes('```\n' + paragraph + '\n\n' + paragraph + '\n```')))
})

test('cuts a long block with no blank line under the byte limit, repeating a table header', () => {
  const rows = Array.from({ length: 40 }, (_, i) => `| row ${i} | ${'á'.repeat(20)} |`)
  const text = ['| Name | Value |', '| --- | --- |', ...rows].join('\n')
  const chunks = chunkMarkdown(text, 50, 400)
  assert.ok(chunks.length > 1)
  for (const chunk of chunks) {
    assert.ok(utf8Length(chunk) <= 400 + 32, `${utf8Length(chunk)} bytes`)
    assert.ok(chunk.startsWith('| Name | Value |\n| --- | --- |'), chunk.slice(0, 40))
  }
})

test('closes and reopens a code fence cut for size', () => {
  const text = ['```ts', ...Array.from({ length: 30 }, (_, i) => `const line${i} = ${i}`), '```'].join('\n')
  const chunks = chunkMarkdown(text, 50, 200)
  assert.ok(chunks.length > 1)
  for (const chunk of chunks) {
    assert.ok(chunk.startsWith('```ts'), chunk)
    assert.ok(chunk.trimEnd().endsWith('```'), chunk)
  }
})

test('counts UTF-8 bytes as Orca does', () => {
  assert.equal(utf8Length('aá€😀'), 1 + 2 + 3 + 4)
})
