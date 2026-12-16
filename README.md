# orca-my-plugins

自作の Orca プラグインを1か所にまとめたリポジトリ。別の PC では、下の1行で入れて `orca plugin update --all` で最新にする。

## 入れ方（別の PC で）

各行をそのまま貼る。コードを動かすプラグインは初回に `approval_required` で止まり、`--approve <fingerprint>` 付きの再実行コマンドが表示されるので、それを貼り直す。

| プラグイン | 何をするか | 入れる1行 |
|---|---|---|
| あなた待ち (`owner-actions`) | 全 Bot の「あなた待ち」を、どの Bot のどの会話から来たか付きで一覧にする | `orca plugin install splaika/orca-my-plugins@owner-actions` |
| 参謀ボード (`sanbo-board`) | 参謀ボード（claude.ai のアーティファクト）の未完了タスクを、期限切れ・今日・今週の順に右サイドバーへ出す。見るだけ（その PC の Claude Code にサインインしていて、ボードを開ける人だけ） | `orca plugin install splaika/orca-my-plugins@sanbo-board` |
| アーティファクト一覧 (`artifact-list`) | Claude が作ったアーティファクトとチャットの図を新しい順に並べ、押すと開く | `orca plugin install splaika/orca-my-plugins@artifact-list` |
| 判定の受付箱 (`verdict-inbox`) | URL を貼って Enter で受け付け、Curator が5分ごとに判定する | `orca plugin install splaika/orca-my-plugins@verdict-inbox` |
| 水族館 (`aquarium`) | 右サイドバーにドット絵の水族館を出す（ネットにもファイルにもつながない） | `orca plugin install splaika/orca-my-plugins@aquarium` |
| 体調ダッシュボード (`health-dashboard`) | Vault の `00_HOME/_health/dashboard.html` を右サイドパネルで見る（その PC に Vault がある場合だけ表示される） | `orca plugin install splaika/orca-my-plugins@health-dashboard` |
| Obsidian Notes (local build) (`notes-local`) | Obsidian の Vault のノートをサイドバーで読む | `orca plugin install splaika/orca-my-plugins@notes-local` |
| Office Viewer (`office-viewer`) | PowerPoint・Word・Excel を読み取り専用でプレビューする | `orca plugin install splaika/orca-my-plugins@office-viewer` |

`@<名前>` はプラグインごとのブランチ（そのプラグインだけをルートに置いたもの）。更新は `orca plugin update --all` で、そのブランチの最新コミットに追いつく。権限が増えた更新だけ再承認を求められる。タグは使わない。

## 元にしたもの・ライセンス

- `artifact-list` は [santii90/orca-plugin-artifact-viewer](https://github.com/santii90/orca-plugin-artifact-viewer)（MIT）の改造版。元の `LICENSE` をそのまま同梱。
- `notes-local` は [moilolon/orca-obsidian-notes](https://github.com/moilolon/orca-obsidian-notes)（MIT）の手元ビルド。元の `LICENSE` をそのまま同梱。
- `health-dashboard` は Chart.js 4.4.1（MIT）を `panel/vendor/` に同梱。

## 仕組み（この PC 側）

- `plugins.json`: どのプラグインをどの開発フォルダから写すかの対応表と、写さないもの（`node_modules`・`.orca`・`.git`・データファイルなど）。`devFolder` を書かないプラグイン（`sanbo-board`）は、このリポジトリの `plugins/<name>` が元で、プルリクエストで直す。
- `scripts/sync.ps1`: 開発フォルダ → `plugins/<name>` に写し、`orca plugin validate` を通し、公開前チェック（`scripts/scan.ps1`）を通ったときだけ `sync: <日時>` でコミットし、main と各プラグインのブランチを push する（強制 push はしない）。変化がなければ何もせず終わる。ログは `%LOCALAPPDATA%\orca-my-plugins-sync.log`。
- `scripts/scan.ps1`: トークン・API キー・メールアドレス・個人名・個人のパス・Vault のパス・データファイルを探す。見つかったら push しない。
