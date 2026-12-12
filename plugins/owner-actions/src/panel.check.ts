// `orca plugin check` renders the panel once per scenario. `requests` stands in for the worker,
// so check does not depend on the bots on this machine.
import { defineCheck } from 'orca/testing'
import { sampleAnswer } from './fixtures'

export default defineCheck({
  some: { requests: { 'actions.list': () => sampleAnswer } },
  none: { requests: { 'actions.list': () => ({ ...sampleAnswer, actions: [] }) } },
  partial: {
    requests: {
      'actions.list': () => ({
        ...sampleAnswer,
        failures: [{ bot: 'Gatekeeper', message: 'orca から応答がありません' }]
      })
    }
  }
})
