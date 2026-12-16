# 参謀ボード（sanbo-board）

参謀ボード（claude.ai のアーティファクト）の未完了タスクを、Orca の右サイドバーに出す。見るだけで、ボードは書き換えない。

- 上に「期限切れ・今日・今週」の件数。続けて、期限切れ → 今日 → 今週（日曜まで）→ 来週以降の順に並ぶ。
- 行を押すと、理由・返事の中身・次の一手が開く。「ボードを開く」で、いつものブラウザにボードを出す。
- 「◯/◯ ◯:◯ 時点」は、そのデータを読んだ時刻。読めなかったときは、前に読んだ内容と、直し方を出す。

## 用意するもの

1. この PC の Claude Code で、ボードを見られるアカウントにサインインしておく。
2. ボードの URL を、次のどちらかに入れる。
   - Orca の設定 → プラグイン → 参謀ボード の「ボードの URL」
   - `%APPDATA%\sanbo-board\config.json`（ボードのデータに名前がない案件は、ここで名前を付けられる）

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

ボードの画面と同じ決まりで数える（`src/model.ts`）。

- 完了の印（`actions/<id>.done`）が付いたもの、先送り中のもの、ボードで「対象外」にした案件のものは出さない。
- 1 日は朝 4 時に切り替わる。
- 単発のメモは「今日やる」「日付つき」だけを数える。ゴールは下に分けて出し、上の件数に入れない。
- ボードのページに直接書かれた固定のタスクは、データベースにないので読まない。

## 確認

`orca plugin validate .`、`orca plugin check .`、`orca plugin test .`、`npx -p typescript tsc -p .`、`claude plugin validate claude-reader`

見本の画像は `orca plugin shot . --scenario board --theme light`（Orca の窓を最小化しているときだけ撮れる）。
