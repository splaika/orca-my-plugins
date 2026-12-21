import { assert, test } from 'orca/testing'
// @ts-expect-error plain JavaScript that Claude Code loads, not Orca
import { register } from '../claude-reader/hooks/register.js'
import { BoardError, claudeArgs, claudeEnv, isBoardUrl, parseOutput } from './reader'

type Answer = { content: { type: string; text: string }[]; isError: boolean }
const page = (docs: unknown[], nextCursor = ''): Answer => ({
  isError: false,
  content: [
    { type: 'text', text: JSON.stringify({ notice: 'n', count: docs.length, nextCursor }) },
    ...(docs.length
      ? [{ type: 'text', text: `<tag-1>\n${docs.map((d) => JSON.stringify(d)).join('\n')}\n</tag-1>` }]
      : [])
  ]
})

/** Runs the Claude plugin's command over a stand-in engine; answers what `claude -p` prints. */
async function runReader(call: (tool: string, args: Record<string, string>) => Answer, isConnected = true) {
  const hooks: Record<string, (...a: unknown[]) => Promise<{ text: string }>> = {}
  register((event: string, ...rest: unknown[]) => {
    hooks[event] = rest.at(-1) as (typeof hooks)[string]
  })
  const $ = {
    mcp: {
      connect: async () => (isConnected ? { isConnected } : { isConnected, reason: 'unlisted', message: 'none' }),
      call: async (_server: string, tool: string, args: Record<string, string>) => call(tool, args)
    }
  }
  const { text } = await hooks['command.run']!($, { args: ' https://claude.ai/artifact/abcdefgh ' })
  return JSON.stringify({ result: `sanbo-board-reader: ${text}` })
}

const codeOf = (stdout: string) => {
  try {
    parseOutput(stdout)
  } catch (error) {
    return (error as BoardError).code
  }
  return null
}

test('reads every page of every collection, and only reads', async () => {
  const tools = new Set<string>()
  const stdout = await runReader((tool, args) => {
    tools.add(tool)
    if (args.collection !== 'tasks') return page([])
    return args.cursor ? page([{ id: 'b', data: { t: '</tag-1>\n{' } }]) : page([{ id: 'a', data: { t: '1' } }], 'more')
  })
  assert.deepEqual([...tools], ['db_list'])
  const docs = parseOutput(stdout)
  assert.deepEqual(docs.tasks, { a: { t: '1' }, b: { t: '</tag-1>\n{' } })
  // v2 only: the old collections are no longer read.
  assert.deepEqual(Object.keys(docs).sort(), ['goals', 'inbox', 'projects', 'tasks'])
})

test('tells apart the ways a read fails', async () => {
  assert.equal(codeOf(await runReader(() => page([]), false)), 'no_server')
  const refused = { isError: true, content: [{ type: 'text', text: 'not found' }] }
  assert.equal(codeOf(await runReader(() => refused)), 'read_failed')
  assert.equal(codeOf(await runReader(() => page([{ id: 'big', tooLarge: true }]))), 'bad_output')
  assert.equal(codeOf(JSON.stringify({ result: 'There is an issue with the selected model' })), 'reader_missing')
  assert.equal(codeOf(''), 'bad_output')
})

test('never lets a run reach a model, and takes only claude.ai artifacts', () => {
  const args = claudeArgs('https://claude.ai/artifact/abcdefgh', 'dir')
  assert.equal(args[args.indexOf('--model') + 1], 'sanbo-board-uses-no-model')
  assert.deepEqual(claudeEnv({ PATH: 'p', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 's', CLAUDE_CONFIG_DIR: 'c' }), {
    PATH: 'p',
    CLAUDE_CONFIG_DIR: 'c',
    CLAUDE_CODE_ARTIFACT: '1'
  })
  assert.ok(isBoardUrl('https://claude.ai/artifact/abcdefgh'))
  for (const bad of ['http://claude.ai/artifact/abcdefgh', 'https://claude.ai.evil.test/artifact/abcdefgh', 'https://claude.ai/artifact/abcdefgh x'])
    assert.ok(!isBoardUrl(bad))
})
