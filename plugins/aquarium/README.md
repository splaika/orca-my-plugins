# 水族館（local.aquarium）

Orca の右サイドバーに、ドット絵の水族館を出すパネル。絵はすべてコードで新しく描いた（画像ファイル・ネット接続・ファイル読み書き・権限なし）。

- いる生き物: 魚8種（しま模様の魚、ネオンの群れ、丸い魚、エンゼル風の平たい魚、ときどき膨らむフグ、細長いダツ風の魚、波打って泳ぐベラ、海藻のかげに隠れるハゼ）、クラゲ、タツノオトシゴ、カニ、タコ（ときどき動き、色が少し変わる）、ときどき横切るウミガメとシャチ（パネル幅の約6割）。
- 景色: 海藻のゆれ、泡、砂と小石・貝・ヒトデ、光の筋、水面のきらめき、ときどきふたが開いて泡と光が出る宝箱。
- 水を押すとエサが落ち、近くの魚が食べに来る。
- 軽さ: 18 fps。パネルが隠れている・ウィンドウが見えていないときは止まる。表示中の CPU は1コアの約2.5%。

## 開く・止める

- 開く: 右サイドバーの「水族館」（星のアイコン）、または `orca plugin open local.aquarium`
- 一時的に止める: `orca plugin disable local.aquarium`（戻すときは `orca plugin enable local.aquarium`）。設定 → プラグイン からも切り替えられる。
- 外す: `orca plugin dev unload %USERPROFILE%\orca\workspaces\general\aquarium-panel`

## 作り

- `orca-plugin.json`: `execution: sandboxed-ui`、`capabilities: []`、右サイドバーのパネル1つだけ。
- `panel/index.html` と `panel/aquarium.js`: キャンバス1枚。小さい生き物は文字で書いたドット表、大きいもの（シャチ・カメ・宝箱）は図形で描いてから数色に丸めてドットにするので、パネルの幅に合わせて大きさが変わる。
- 確認: `orca plugin validate .`、`orca plugin shot local.aquarium`
