# アーティファクト一覧（Orca プラグイン）

この PC で Claude が作った **claude.ai のアーティファクト** と **Orca のチャットに出した図（HTML）** を、Orca の右サイドバーに新しい順で並べ、押すと開くプラグイン。Bot のチャット（Curator・Steward・Nest など）で作ったものも、ワークスペースを選ばずに出る。

## 元のプラグインとクレジット

[santii90/orca-plugin-artifact-viewer](https://github.com/santii90/orca-plugin-artifact-viewer)（作者 **Santiago Vazquez / santii90**、MIT ライセンス）を元にした改造版。取り込んだ版は `47763df`。ライセンス表記は `LICENSE` にそのまま残している。元の作者に感謝します。

元のプラグインは「選んでいるワークスペースのリポジトリ」の会話だけを見るため、ワークスペースを選んでいない Bot の画面では何も出なかった。この版で変えたこと:

- **範囲「すべて」（最初からこれ）**: `~/.claude/projects` のすべての会話の記録から集める。ワークスペースは要らない。「リポジトリ」「作業場所」の範囲も残している。
- **作ったところ**: 会話をした場所が `~/.orca/bots/<フォルダ>` なら、そのフォルダの `bot.json` の名前（例: `new-bot` → Curator）を出す。それ以外はワークスペース名かフォルダ名。行の2行目に「作ったところ · チャットの題名」を出し、「作ったところ」で絞り込める。
- **開き方**: 選んでいるワークスペースがあればそこ、なければその項目を作った Bot のフォルダ（Orca がフォルダ型ワークスペースとして持っている）に、Orca の内蔵ブラウザのタブで開く。どちらもだめなら、いつものブラウザで開き、パネルにそう出す。
- **もう開いているものはそのタブに戻る**: 2回目に押すと、新しいタブを作らずに開いてあるタブへ切り替える（ページの読み込みもない）。タブを閉じた・別のページへ移った・開いたあとに中身が更新されたときは、新しく開き直す。いつも新しいタブで開きたいときは Alt+Enter。押した直後から、行の点滅と「開いています…」で動いていることを示す。
- **消えた図**: チャットの作業フォルダ（`%APPDATA%\orca\chat-scratch\<id>\`）が片付けられてファイルがない図は、消さずに薄く出し「ファイルが消えています」と書く。
- **記録のない図**: 作業フォルダにあるのに Claude の会話の記録がない図（ほかのエージェントのチャットで作ったもの）も「会話の記録なし」として出す。
- **日本語の画面**: 表示は日本語だけ。横スクロールが出ないよう、表示は1つのリストにまとめた（元の「カード」「チャットごと」の表示は外した）。
- **プレビュー画像は最初は切ってある**（Windows で遅いため）。設定でオンにできる。
- **一覧から消す・戻す**: 行の目のアイコン（または Delete キー、「…」の「一覧から消す」）で一覧から外す。消したものはプラグインの保存場所に控えるだけなので、「消したもの」の絞り込みから「戻す」で元に戻せる。claude.ai のアーティファクトは、claude.ai 上の本体は消えない（一覧から消すだけ）。
- **ファイルも削除（チャットの図だけ）**: 「…」→「ファイルも削除…」→ パネルの中の確認で「ごみ箱へ移す」。`%APPDATA%\orca\chat-scratch\<id>\<名前>.html` の1ファイルだけを Windows のごみ箱へ移す（フォルダは消さない）。ごみ箱から戻せる。
- **名前を変える**: 行の鉛筆（または F2）で題名を書き換える。Enter で決定、Esc でやめる、空にすると元の名前に戻る。プラグインの保存場所に控えるだけで、claude.ai やファイルの題名は変わらない。元の名前は行のツールチップと、選んだ行の詳しい欄に出る。検索は新しい名前でも元の名前でも当たる。
- **MCP で公開したものも出す（0.1.1）**: Orca の Agent や Bot は claude.ai の `Artifact` ツールではなく、claude-artifacts の MCP ツール（`publish_version`・`publish_files`・`edit_version`）で公開する。これまではそれを拾わず、一覧に出なかった。いまはこの3つも拾う。`slug` を渡していれば更新、なければ新規。題名は渡した `title`、なければ公開結果の題名、それもなければ前の題名のまま。一覧の控え（キャッシュ）の版を上げたので、入れ直した最初の読み込みで会話の記録を全部読み直す。
- **別のプラグインとして入る**: id は `artifact-list`、一覧の控えは `%LOCALAPPDATA%\orca-artifact-list` に置く。元のプラグインと同時に入れても混ざらない。

## 何を読み、何をするか

- 読むもの: `~/.claude/projects/**/*.jsonl`（アーティファクトの公開結果（`Artifact` ツールと claude-artifacts の MCP ツール）と `::orca-visual` の行だけを拾う）、`~/.orca/bots/*/bot.json`（Bot の名前だけ）、`%APPDATA%\orca\chat-scratch\<id>\*.html`（題名と更新時刻だけ）。
- 書くもの: プラグインの保存場所（ピン留め・一覧から消したもの・変えた名前・このプラグインで開いたタブの番号と URL を新しい順に100件まで）。「ファイルも削除」を確かめたときだけ、その図の HTML 1つをごみ箱へ移す（PowerShell で `Microsoft.VisualBasic.FileIO.FileSystem.DeleteFile` の SendToRecycleBin。ファイルの場所は環境変数で渡し、コマンドの文字には入れない）。
- 動かすもの: `orca tab create` / `orca tab switch` / `orca tab list`（Orca の内蔵ブラウザでタブを開く・開いてあるタブへ戻る）。Orca の中で開けないときだけ、Windows の既定のブラウザに URL を渡す（`rundll32 url.dll,FileProtocolHandler`、シェルは使わない）。開くのは `https://claude.ai/...artifact/...` と `file:///...` だけ。
- 外へ出すもの: なし。プレビュー画像をオンにしたときだけ、元のプラグインと同じく Orca の CDN 許可リスト（jsDelivr・unpkg・cdnjs・esm.sh・Google Fonts）に限った見えないブラウザで図を描く。
- Orca に求める権限: ワークスペースと Agent の状態を読む、自分の保存場所と設定。

## 開発

```sh
orca plugin validate .
orca plugin test .                     # 会話の記録の読み取り・worker・パネルのテスト
node --test panel/model.test.mjs       # パネルの純粋関数だけ
orca plugin dev load .                 # 読み込み（Orca が承認を求める）
orca plugin dev request . artifacts.list --data '{"scope":"all"}'
```

型チェックは `node scripts/release-check.mjs` が TypeScript 5 を一時フォルダに入れて行う。コミュニティのカタログには出さない。

### 開く速さ

`orca` コマンドは1回動かすだけで Windows では 1.3 秒以上（混んでいると 2〜4 秒）かかる。ほとんどはプログラムが立ち上がる時間で、命令そのものは数ミリ秒〜0.4 秒で終わる。そこで次のように作ってある。

- **待たせておく**（`src/warm.ts`）: Orca に入っている CLI を1つだけ先に立ち上げ、標準入力で命令を渡す。パネルにマウスが来たとき（と開いたとき）に立ち上げ、10 分使わないか、プラグインのワーカーが止まると終わる。メモリは 100 MB 前後。中のファイルの場所（`resources/app.asar.unpacked/out/cli/cli-main.js`）は Orca の公開された決まりではないので、見つからない・動かないときは今までどおり `orca.exe` を毎回動かす（遅いが同じ動き）。macOS も今までどおり。
- **読み込みを待たない**: `orca tab create` はページを読み終えるまで返事をしないが、タブはその前に出ている。`orca tab list` に出た時点で「開いた」とする。
- **切り替え（`orca tab switch`）に頼らない**: Orca はタブごとに命令を順番に片づけ、最初の命令の前に補助プログラム（agent-browser）の片づけを最長 3 秒待つ。読み込み中のタブへの切り替えは読み終わるまで返らず、片づけが間に合わないと `Could not reset stale helper session` で失敗する。だから、開いたばかりのタブには切り替えず、切り替えは 1.5 秒で見切って新しいタブで開く。やり直しはしない。
- **続けて押したとき**: 前の項目のタブが出るのだけを待つ（読み込みは待たない）。

`orca plugin logs splaika.artifact-list` に、開くたびに `open <項目>: joined; quick cli, click->worker 6ms, prepare 4ms, turn 0ms, pane 12ms, create 134ms` の形で段ごとの時間が出る（`shown` = 開いてあるタブに戻った、`joined` = 図の枠にタブを足した、`none` = 隣の枠で開いた。`cold cli` は毎回 `orca.exe` を動かしたとき）。

## ライセンス

MIT（元の著作権表記は `LICENSE` のとおり）
