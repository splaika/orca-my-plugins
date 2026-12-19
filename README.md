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

## ペット（黒柴 ドット絵 v4）

![黒柴 ドット絵 v4 の動きの一覧](pets/kuro-shiba-pixel-v4.gif)

Orca のプラグインにはペットを入れられないので、`orca plugin install` ではなく、ダウンロードして Orca のメニューから取り込む。

1. PowerShell に次の3行を貼る。「ダウンロード」に `kuro-shiba-pixel-v4.codex-pet` フォルダができる。

   ```powershell
   $d = "$HOME\Downloads\kuro-shiba-pixel-v4.codex-pet"; New-Item -ItemType Directory -Force $d | Out-Null
   $u = 'https://raw.githubusercontent.com/splaika/orca-my-plugins/main/pets/kuro-shiba-pixel-v4.codex-pet'
   'pet.json', 'spritesheet.png' | ForEach-Object { Invoke-WebRequest -UseBasicParsing "$u/$_" -OutFile "$d\$_" }
   ```

2. Orca の設定 →「実験的機能」で「ペット」をオンにする（もうペットが出ていれば飛ばす）。
3. 画面下のステータスバーで、いまのペットの名前を押す →「ペットを選択」→「.codex-pet バンドルをインポートします…」→ 1 のフォルダを選ぶ。

取り込むと、そのまま黒柴に切り替わる。ダウンロードしたフォルダは消してよい。`orca plugin update --all` では更新されないので、新しい版が出たら同じ手順で取り込み直す。

## 元にしたもの・ライセンス

- `artifact-list` は [santii90/orca-plugin-artifact-viewer](https://github.com/santii90/orca-plugin-artifact-viewer)（MIT）の改造版。元の `LICENSE` をそのまま同梱。
- `notes-local` は [moilolon/orca-obsidian-notes](https://github.com/moilolon/orca-obsidian-notes)（MIT）の手元ビルド。元の `LICENSE` をそのまま同梱。
- `health-dashboard` は Chart.js 4.4.1（MIT）を `panel/vendor/` に同梱。

## 仕組み（この PC 側）

- `plugins.json`: どのプラグインをどの開発フォルダから写すかの対応表と、写さないもの（`node_modules`・`.orca`・`.git`・データファイルなど）。`devFolder` を書かないプラグイン（`sanbo-board`）は、このリポジトリの `plugins/<name>` が元で、プルリクエストで直す。
- `scripts/sync.ps1`: 開発フォルダ → `plugins/<name>` に写し、`orca plugin validate` を通し、公開前チェック（`scripts/scan.ps1`）を通ったときだけ `sync: <日時>` でコミットし、main と各プラグインのブランチを push する（強制 push はしない）。変化がなければ何もせず終わる。ログは `%LOCALAPPDATA%\orca-my-plugins-sync.log`。
- `scripts/scan.ps1`: トークン・API キー・メールアドレス・個人名・個人のパス・Vault のパス・データファイルを探す。見つかったら push しない。
- `artifact-list` は GitHub が正本。直すときはこのリポジトリの `plugins/artifact-list` をプルリクエストで直す。`plugins.json` に `devFolder` がないので、同期は開発フォルダから写さず、配布用ブランチの更新だけを続ける。
- 本名を公開しないための歯止め：探す名前は、公開しないファイル `%LOCALAPPDATA%\orca-my-plugins-names.txt`（1 行に 1 つ）に書く。ないと名前の検査だけ飛ばして警告を出す。送るコミットの作者かコミッターのメールが GitHub の noreply でなければ、何も push しない。
