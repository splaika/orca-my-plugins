// `orca plugin check` renders the panel once per scenario. `requests` stands in for the worker,
// so check does not depend on the queue file or the bots on this machine.
import { defineCheck } from 'orca/testing'
import { emptyState, usedState } from './fixtures'

export default defineCheck({
  first: { requests: { 'inbox.state': () => emptyState } },
  used: { requests: { 'inbox.state': () => usedState } }
})
