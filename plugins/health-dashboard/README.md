# 体調ダッシュボード（Orca パネル）

`%USERPROFILE%\Obsidian Vault desktop\00_HOME\_health\dashboard.html`（毎朝 Vital が作り直す）を、
Orca の右サイドパネルで読み直して表示する。

- `src/worker.ts` がこの PC でファイルを読み、変わったらパネルに知らせる（外部送信なし）。
- `panel/index.html` がダッシュボードの HTML を差し込み、同梱の Chart.js 4.4.1（`panel/vendor/`, MIT）で描く。
- 開いたとき・「更新」ボタン・ファイル変更時・パネルに戻ったとき・5分ごとに読み直す。

変更したら `orca plugin test .` → `orca plugin check .` → `orca plugin install <このフォルダ>`（承認が出る）。
