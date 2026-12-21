// The panel's Japanese for states that need more than a label.
import type { ProblemCode, Reply, Task } from './protocol'
import type { Tone } from 'orca'

/** What went wrong and what to do about it, for someone who does not read code. */
export const PROBLEMS: Record<ProblemCode, { title: string; todo: string }> = {
  no_url: {
    title: 'ボードの場所がまだ決まっていません',
    todo: 'Orca の設定 → プラグイン → 参謀ボード の「ボードの URL」に、ボードを開いたときのアドレスを入れてください。'
  },
  bad_url: {
    title: 'ボードの URL が正しくないようです',
    todo: 'https://claude.ai/artifact/ で始まるアドレスを、設定の「ボードの URL」に入れ直してください。'
  },
  no_claude: {
    title: 'Claude Code が見つかりません',
    todo: 'この PC に Claude Code を入れるか、設定の「Claude Code の場所」に claude.exe の場所を入れてください。'
  },
  timeout: {
    title: '時間がかかりすぎたので、読み込みをやめました',
    todo: 'ネットワークを確かめて、少し待ってから更新ボタンを押してください。'
  },
  reader_missing: {
    title: 'Claude Code の読み取り部品が動きませんでした',
    todo: 'Claude Code を最新版にしてから、更新ボタンを押してください。AI は動いていないので、利用枠は減っていません。'
  },
  no_server: {
    title: 'Claude Code から claude.ai につながりません',
    todo: 'Claude Code を開いてサインインしているか確かめてから、更新ボタンを押してください。'
  },
  read_failed: {
    title: 'ボードを読めませんでした',
    todo: 'ボードを開けるか確かめてから、更新ボタンを押してください。'
  },
  bad_output: {
    title: '読み込んだ内容が、いつもと違う形でした',
    todo: 'もう一度、更新ボタンを押してください。続くときは、プラグインの直しが必要です。'
  }
}

const REPLIES: Record<Reply['kind'], { label: string; tone: Tone }> = {
  answer: { label: '返事あり：回答', tone: 'success' },
  checking: { label: '返事あり：確認中', tone: 'warning' },
  question: { label: '返事あり：逆質問', tone: 'danger' },
  none: { label: '返事なし', tone: 'neutral' }
}

/** Null for a task nobody owes an answer on. "Not looked at yet" is not "no reply". */
export function replyLabel(task: Task): { label: string; tone: Tone } | null {
  if (task.reply) return REPLIES[task.reply.kind]
  return task.status === 'waiting' ? { label: '返事は未確認', tone: 'neutral' } : null
}
