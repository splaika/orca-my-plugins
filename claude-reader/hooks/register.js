// A Claude Code plugin with one slash command, run as `claude -p "/sanbo-board-read <url>"`.
// The command is answered here, so no model runs: it only calls the claude-artifacts server's
// db_list through Claude Code's own connection and prints the documents. It never writes.
const SERVER = 'claude-artifacts'
const COMMAND = 'sanbo-board-read'
/** ../../src/reader.ts looks for this before the JSON. */
const MARK = 'SANBO_BOARD_V1 '
const COLLECTIONS = ['acts', 'actions', 'taskmeta', 'loose', 'goals', 'replies', 'projmeta', 'customproj']
const MAX_PAGES = 20

class ReadFailure extends Error {}

async function readCollection($, slug, collection) {
  const pages = []
  let cursor = ''
  for (let i = 0; i < MAX_PAGES; i++) {
    const args = cursor ? { slug, collection, limit: 1000, cursor } : { slug, collection, limit: 1000 }
    const result = await $.mcp.call(SERVER, 'db_list', args)
    const texts = result.content.filter((b) => b.type === 'text').map((b) => b.text ?? '')
    if (result.isError) throw new ReadFailure(texts.join('\n').slice(0, 500))
    // Block 0 is a JSON summary with nextCursor; block 1, when there is one, holds the documents.
    cursor = JSON.parse(texts[0]).nextCursor ?? ''
    if (texts[1]) pages.push(texts[1])
    if (!cursor) return pages
  }
  throw new ReadFailure(`${collection}: more than ${MAX_PAGES} pages`)
}

async function readBoard($, slug) {
  const server = await $.mcp.connect(SERVER)
  if (!server.isConnected) return { ok: false, code: 'no_server', message: `${server.reason}: ${server.message}` }
  try {
    const entries = await Promise.all(COLLECTIONS.map(async (c) => [c, await readCollection($, slug, c)]))
    return { ok: true, pages: Object.fromEntries(entries) }
  } catch (error) {
    return { ok: false, code: 'read_failed', message: String(error?.message ?? error) }
  }
}

/** @type {import('claude-code').Register} */
export const register = (on) => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: COMMAND, description: 'Print a board as JSON (read only)' })
    return next(e)
  })
  on('command.run', { command: COMMAND }, async ($, e) => ({
    text: MARK + JSON.stringify(await readBoard($, e.args.trim()))
  }))
}
