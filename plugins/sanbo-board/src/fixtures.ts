// Made-up board data for tests, `orca plugin check` and screenshots. Days count from now, so the
// groups stay filled whenever it is drawn.
import { boardToday } from './model'
import type { BoardAnswer, Snapshot, Task } from './protocol'

const DAY_MS = 24 * 60 * 60 * 1000
const inDays = (n: number): string => boardToday(Date.now() + n * DAY_MS)

const task = (id: string, title: string, due: string, more: Partial<Task> = {}): Task => ({
  id,
  title,
  due,
  why: '',
  project: null,
  snooze: null,
  reply: null,
  waiting: false,
  ...more
})

export function sampleSnapshot(readAt = Date.now() - 3 * 60 * 1000): Snapshot {
  return {
    readAt,
    hidden: 0,
    tasks: [
      task('t1', 'みどり商事へ見積もりの回答を催促する', inDays(-6), {
        why: '先週の月曜に送付済み。金額の確認に時間がかかっているとのこと。',
        project: 'みどり商事',
        waiting: true,
        reply: {
          kind: 'checking',
          who: 'みどり商事 青山さん',
          summary: '部内で金額を確認中。週明けに返事をもらえる見込み。',
          next: '青山さん：部長の承認を取る',
          checkedAt: Date.now() - 2 * 60 * 60 * 1000
        }
      }),
      task('t2', '勉強会の会場を予約する', inDays(-1), { why: '候補は 2 つ。人数が決まったら押さえる。' }),
      task('t3', '週次レポートを出す', inDays(0), { why: '毎週この曜日に提出。先週の数字を入れ替えるだけ。' }),
      task('t4', 'そらまめ製作所の契約書を確認する', inDays(0), {
        why: '第 4 条の期間だけ見直しが必要。',
        project: 'そらまめ製作所',
        snooze: inDays(0)
      }),
      task('t5', '新しい提案書の構成を決める', inDays(1), { project: '提案づくり' }),
      task('t6', 'デモ環境の動作を確かめる', inDays(9), { why: '来月の説明会で使う。' }),
      task('t7', '来期の計画を下書きする', inDays(20), { snooze: inDays(5) })
    ],
    goals: [
      { id: 'g1', title: '説明会を 3 回ひらく', due: inDays(-3), snooze: null },
      { id: 'g2', title: '提案書のひな形をそろえる', due: inDays(30), snooze: null }
    ]
  }
}

export const SAMPLE_URL = 'https://claude.ai/artifact/00000000-0000-0000-0000-000000000000'

export function sampleAnswer(more: Partial<BoardAnswer> = {}): BoardAnswer {
  return { snapshot: sampleSnapshot(), boardUrl: SAMPLE_URL, problem: null, ...more }
}
