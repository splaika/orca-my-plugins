# 判定の受付箱（local.verdict-inbox）

右サイドバーの入力欄1つに URL（記事・X の投稿・orca.dev のプラグインなど、いくつでも）を貼って Enter を押すと、受け付けて `%APPDATA%\verdict-inbox\queue.jsonl` に1件1行 `{"url":"...","at":"<ISO 時刻>"}` を足す（フォルダがなければ作る）。パネルには「受け付けました。5分以内に判定の会話に返事が出ます」と出る。

Curator の自動実行「判定の受付箱（5分ごとに届いた URL を判定）」が5分ごとに会話「判定の受付箱」（`ba9f59a7-9a67-4ae9-9585-1da0d3d5cda1`）で queue.jsonl を読み、判定して、読んだ行を done.jsonl に移す。queue.jsonl が空のときは事前チェックで止まる（費用なし）。

- **確かめること**: http(s) の URL だけ受け付ける。それ以外の語は「URL ではないので入れませんでした」。24時間以内に受け付けた URL（`#` 以降は無視して同じとみなす）は「〇〇:〇〇 に受け付け済み」と出して入れない。
- **一覧**: 受け付けた URL を新しい順に20件、時刻付き。押すとそのページを開く。「会話を開く」で Curator の会話を開く（`orca bot chats open`）。会話が変わったときだけ、設定「開く会話の id」に入れる。
- **保存しているもの**: 受け付けた URL の控え（最大200件、24時間の重複確認用）はプラグインの保存場所（`storage:own`）。外へは何も送らない。

## 確認

```sh
npx -p typescript@5 tsc -p .
orca plugin test .      # 受け付けの規則と、実ファイルへの追記
orca plugin check .
orca plugin dev load .
```
