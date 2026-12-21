// `orca plugin check` draws the panel once per scenario; `orca plugin shot . --scenario <name>`
// takes its picture. `requests` stands in for the worker, so no real board is read.
import { defineCheck } from 'orca/testing'
import { sampleAnswer, sampleSnapshot } from './fixtures'
import type { BoardAnswer } from './protocol'

const answering = (a: BoardAnswer) => ({ requests: { 'board.get': () => a, 'board.refresh': () => a } })
const HOUR_MS = 60 * 60 * 1000

export default defineCheck({
  board: answering(sampleAnswer()),
  empty: answering(sampleAnswer({ snapshot: { readAt: Date.now(), tasks: [], goals: [], hidden: 0, undecided: 0 } })),
  unset: answering({ snapshot: null, boardUrl: null, problem: { code: 'no_url', detail: '' } }),
  failed: answering(
    sampleAnswer({
      snapshot: sampleSnapshot(Date.now() - 5 * HOUR_MS),
      problem: { code: 'no_server', detail: 'unlisted' }
    })
  )
})
