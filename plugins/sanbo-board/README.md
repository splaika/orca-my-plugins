# 参謀ボード（sanbo-board）

参謀ボード（claude.ai のアーティファクト）の未完了タスクを、Orca の右サイドバーに出す。見るだけで、ボードは書き換えない。

- 上に「期限切れ・今日・今週」の件数。続けて、期限切れ → 今日 → 今週（日曜まで）→ 来週以降の順に並ぶ。
- 行を押すと、理由・返事の中身・次の一手が開く。「ボードを開く」で、いつものブラウザにボードを出す。
- 「◯/◯ ◯:◯ 時点」は、そのデータを読んだ時刻。読めなかったときは、前に読んだ内容と、直し方を出す。

## 用意するもの

1. この PC の Claude Code で、ボードを見られるアカウントにサインインしておく。
2. ボードの URL を、次のどちらかに入れる。
   - Orca の設定 → プラグイン → 参謀ボード の「ボードの URL」
   - `%APPDATA%\sanbo-board\config.json`（`projects` に名前がない案件は、ここで名前を付けられる）

     ```json
     { "boardUrl": "https://claude.ai/artifact/…", "projectNames": { "案件のキー": "出したい名前" } }
     ```

## データの読み方

パネルがワーカーに頼み、ワーカーが `claude -p "/sanbo-board-read <URL>"` を動かす。このコマンドは同梱の Claude Code プラグイン（`claude-reader/`）が答え、Claude Code 自身の接続で `claude-artifacts` サーバーの `db_list` だけを呼ぶ。

- **AI は動かないので、利用枠は使わない。** 万一コマンドが効かず AI に渡っても、存在しないモデル名を指定してあるので、その場で失敗して終わる。
- 認証の情報には触らない。サインインも通信も Claude Code がする。
- 読むのは、パネルが見えていて、前に読んでから 15 分たったときと、更新ボタンを押したとき。1 回 5〜12 秒。
- 読んだ写しは `%APPDATA%\sanbo-board\snapshot.json` に置く（この PC の中だけ）。
- `claude -p` では `claude-artifacts` が最初は切ってあるので、環境変数 `CLAUDE_CODE_ARTIFACT=1` を付けて動かす。この変数は公開の説明書に載っていないため、Claude Code の更新で効かなくなることがある。そのときはパネルに「つながりません」と出る。

## 数え方

ボードの v2 のデータ（`tasks`・`projects`・`goals`・`inbox`）を読み、ボードの画面と同じ決まりで数える（`src/model.ts`）。タスクの状態は `tasks/<id>.status` だけで決める。件名の言葉や旧形のコレクション（`acts`・`actions`・`taskmeta`・`replies` など）は読まない。

- `status` が `done` のもの、`archived` のもの、`projects/<id>.active` が `false` の案件のものは出さない。
- 並べる日は、先送り中（`snoozed`）なら `snoozeUntil`、返事待ち（`waiting`）なら `wait.nextCheck`、ほかは `due`。先送り中は、その日が来るまで下の「先送り中」に数えるだけにする。
- 返事待ちは期限切れにしない。確かめる日を過ぎたものは「今日」に出す。「返事は未確認」の印は `status` が `waiting` のときだけ付く。
- 返事の中身（回答・確認中・逆質問）は、受信見張り Bot が `wait` に書いたものを出す。
- 1 日は 0 時に切り替わる。
- ゴールは下に分けて出し、上の件数に入れない。取り込みの判断待ち（`inbox` の `status` が `new`）は件数だけを一番下に出す。

## 確認

`orca plugin validate .`、`orca plugin check .`、`orca plugin test .`、`npx -p typescript tsc -p .`、`claude plugin validate claude-reader`

見本の画像は `orca plugin shot . --scenario board --theme light`（Orca の窓を最小化しているときだけ撮れる）。
