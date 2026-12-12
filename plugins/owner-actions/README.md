# あなた待ち（local.owner-actions）

全 Bot の「あなた待ち（needs you）」項目を1つのサイドバーに並べる Orca プラグイン。
各行に、項目名・聞かれていること（問いと選択肢）・どの Bot か・どの会話から来たか・最終更新を出す。
項目名かリンクのボタンを押すと、その会話を Bot のタブで開く。

- 読み方: ワーカーが `orca bot list --json` と `orca bot item list --bot <名前> --status needs_you --json` を実行する（Orca のホスト API に Bot 項目の読み取りが無いため）。
- 開き方: `orca bot chats open <会話id> --bot <名前> --focus`。閉じた会話は開けない。
- 更新: パネルを開いたときと、更新ボタン。時刻の自動更新はしない（相対時刻は Orca が刻む）。
- 3日以上動きのない項目に「3日以上」を付ける。

確認: `orca plugin test .`、`orca plugin check .`、`npx -p typescript tsc -p .`
