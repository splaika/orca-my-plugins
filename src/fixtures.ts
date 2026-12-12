// Sample answers shared by tests and check scenarios. Times are fixed so shots are stable.
import type { ActionsAnswer } from './protocol'

export const NOW = 1796860000000
const HOUR = 60 * 60 * 1000

export const sampleAnswer: ActionsAnswer = {
  bots: ['Curator', 'Gatekeeper', 'Ledger', 'Steward'],
  failures: [],
  fetchedAt: NOW,
  actions: [
    {
      key: 'Steward#95',
      bot: 'Steward',
      number: 95,
      title: '使い終わった作業場所を閉じてよいか',
      question: '3つの作業場所が7日以上動いていません。',
      decisions: [{ question: '閉じますか？', options: ['全部閉じる', '残す', '一つずつ見る'] }],
      chat: { id: 'c-95', title: '使い終わった作業場所を閉じる（毎日） run 11', kind: 'automation' },
      updatedAt: NOW - 3 * HOUR,
      createdAt: NOW - 30 * HOUR
    },
    {
      key: 'Curator#81',
      bot: 'Curator',
      number: 81,
      title: '自宅PCと会社PCの bot が Relay 経由で依頼と返事を受け渡す',
      question: '残りは、あなたが手で行う2つです。',
      decisions: [{ question: '会社の鍵を作って、会社PCに置けましたか？', options: ['作って置いた', 'まだ', '詰まった'] }],
      chat: { id: 'c-81', title: 'A2A方式でOrca同士をPC間連携する方法', kind: 'chat' },
      updatedAt: NOW - 120 * HOUR,
      createdAt: NOW - 130 * HOUR
    },
    {
      key: 'Ledger#33',
      bot: 'Ledger',
      number: 33,
      title: '11月の領収書を Drive に入れてよいか',
      question: null,
      decisions: [],
      chat: { id: 'c-33', title: 'Home', kind: 'home' },
      updatedAt: NOW - 20 * HOUR,
      createdAt: NOW - 40 * HOUR
    }
  ]
}
