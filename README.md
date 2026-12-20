# ひなんウォッチ 自動投稿

[ひなんウォッチ](https://saigai.hinan.org)が集めている災害情報のうち、国内の重要なものを Instagram に自動で投稿するプログラムです。
GitHub の定期実行（Actions）で動き、サーバーや有料の契約は使いません。

- 見るもの：気象庁が公開している防災情報（警報、土砂災害警戒情報、洪水予報、津波、噴火、地震など）
- 投稿するもの：危険度3以上（ひなんウォッチの5段階の目安）の新しい情報。画像1枚と説明文
- 危険度の決め方：サイト本体と同じプログラムをそのまま使う（`src/site-core.mjs`）

## 何が投稿されるか

| 情報 | 投稿するとき |
|---|---|
| 気象警報・危険警報・特別警報 | その地域に新しく出たとき、強まったとき、警戒する現象が増えたとき |
| 土砂災害警戒情報 | その県に新しく出たとき |
| 指定河川洪水予報 | 氾濫警戒情報以上が出たとき、段階が上がったとき |
| 記録的短時間大雨情報 | 出たとき（同じ県は2時間に1回まで） |
| 津波注意報・津波警報・大津波警報 | 出たとき、切り替わったとき |
| 噴火警報（レベル3以上）・噴火速報 | 出たとき、引き上げられたとき |
| 地震 | 最大震度5弱以上。1つの地震につき1回 |
| 南海トラフ地震臨時情報など | 出たとき |

投稿しないもの：注意報、内容が変わらない続報、解除の知らせ、海上警報、竜巻注意情報、海外の情報、訓練や試験の電文、発表から2時間を過ぎたもの。

同じ種類・同じ危険度の発表が重なったときは、1つの投稿にまとめます（例：「気象警報 3地域に新しく発表」）。
投稿は1回の実行で4件まで、24時間で40件までです。

## 動かすまでの手順

1. **このリポジトリを GitHub に置く**（公開リポジトリ。非公開だと Actions の無料枠が足りません）
2. **試運転を見る**：置いた時点から5分ごとに動きます。鍵を入れるまでは試運転で、Instagram には何も送りません。
   - Actions の画面で、それぞれの実行の「Summary」に、投稿する内容が出ます。
   - 画像は `cards` ブランチに、記録は `data` ブランチの `log/` に入ります。
3. **Instagram の準備**：投稿先のアカウントをプロアカウント（クリエイターまたはビジネス）に切り替えます。
4. **鍵を作る**（Meta の開発者サイト developers.facebook.com）
   1. アプリを作ります。使い道（Use case）は「Manage messaging & content on Instagram」。アプリはビジネスポートフォリオの持ち物にします（そうしないと次の画面が出ません）。
   2. Use cases →「Manage messaging & content on Instagram」→ Customize →「API setup with Unified login」を開きます。
   3. Step 1：「Create new configuration」→「Use this configuration」。Redirect URL には https で始まる自分のページ（例：`https://saigai.hinan.org/`）を入れて Save。
   4. Step 2「Generate access tokens」：「Add account」で投稿先のアカウントを Instagram Tester として招待します。
   5. 招待を、Instagram（ウェブ）の Settings → Website permissions → Apps and websites → Tester Invites で承認します。
   6. 「Generate token」を押してログインし、出てきた鍵をコピーします（鍵は1回しか表示されません）。
5. **鍵を入れる**：このリポジトリの Settings → Secrets and variables → Actions → 「New repository secret」で、名前を `IG_ACCESS_TOKEN`、値を発行した鍵にして保存します。
6. **本番にする**：同じ画面の「Variables」タブで、名前 `POST_ENABLED`、値 `true` を作ります。次の実行から投稿が始まります。
   - 本番にした時点で出ている警報などは投稿しません。そのあとに新しく出たものから投稿します。
   - 鍵が投稿先（既定は `hinan.watch`）とは別のアカウントのものだった場合は、投稿しません。

**鍵の期限。** 鍵がいつまで使えるかは、上の Step 1 の設定で決まります（設定の画面に表示されます）。週に1回の「鍵の点検」が期限を調べ、
残り2週間を切ると失敗のメールで知らせます。そのときは 4-6 をもう一度行って、`IG_ACCESS_TOKEN` を入れ直してください。

以前からあるアプリで「API setup with Instagram login」を使っている場合の鍵（`IG` で始まる、60日で切れる鍵）も使えます。
その場合は「鍵の点検」が期限を延ばします。下の `SECRETS_PAT` を入れておくと、延ばしたあとの鍵の入れ直しまで自動になります。

### 設定の一覧

Settings → Secrets and variables → Actions で設定します。

| 名前 | 種類 | 内容 |
|---|---|---|
| `IG_ACCESS_TOKEN` | Secret | Instagram の鍵。なければ試運転 |
| `SECRETS_PAT` | Secret（任意） | 以前の方式の鍵（`IG` で始まる）の入れ直しを自動にするための GitHub の鍵。Fine-grained token で、このリポジトリだけ・権限は「Secrets: Read and write」 |
| `IG_API` | Variable（任意） | 鍵の種類。`facebook`（新しい方式）か `instagram`（以前の方式）。省略すると鍵の先頭の文字で見分ける |
| `POST_ENABLED` | Variable | `true` のときだけ投稿する。消すか別の値にすると試運転に戻る |
| `IG_EXPECTED_USERNAME` | Variable（任意） | 投稿先のアカウント名。既定は `hinan.watch`。鍵が別のアカウントのものなら投稿しない |
| `MIN_LEVEL` | Variable（任意） | 投稿する危険度の下限。3〜5（既定3。2以下にはできません） |
| `EXCLUDE_CATS` | Variable（任意） | 投稿しない種別。既定は `marine`（海上警報）。外さないなら `none` |
| `MAX_PER_DAY` / `MAX_PER_RUN` | Variable（任意） | 24時間・1回あたりの投稿数の上限（既定 40・4） |
| `MAX_AGE_MIN` | Variable（任意） | 発表から何分までを投稿するか（既定 120） |

### 止める・戻す

- すぐ止める：`POST_ENABLED` を消す（試運転に戻る）。または Actions の画面で「自動投稿」を Disable workflow。
- 手動で1回動かす：Actions →「自動投稿」→ Run workflow。
- 動作確認だけをする：同じ画面で「動作確認だけをする」にチェックを入れて Run workflow。見本の画像を作り、画像の置き場まで確かめます（投稿はしません）。

## 知っておくこと

- **速報ではありません。** GitHub の定期実行は最短5分おきで、混み合うと数分〜数十分遅れたり、とばされたりします。画像と説明文には必ず発表時刻を入れています。
- **投稿のあとに状況が変わります。** 解除や切り替えは投稿しません。最新の状況は気象庁や自治体の発表で確かめる前提です。
- **危険度は独自の目安です。** 公式の「警戒レベル」そのものではありません（画像と説明文にも書いています）。
- **GitHub の規約。** GitHub は Actions を、リポジトリのソフトウェアの開発と関係のない処理や、サーバーの代わりに使うことを勧めていません（負担が小さければ許容されることがある、という書き方です）。この使い方が止められた場合は、同じプログラムを別の場所（自分のパソコン、有料のサーバーなど）で `node src/main.mjs` として動かせます。
- **60日間リポジトリに動きがないと、定期実行は自動で止まります。** このプログラムは1時間に1回 `data` ブランチに記録を書くので、動いている間は止まらない見込みです。
- **画像の置き場。** Instagram は画像を「公開されているアドレス」から取りに来る方式です。画像は `cards` ブランチに置き、毎回その回の分だけに置き換えます。

## しくみ

```
気象庁のフィード ─→ 読む（サイト本体と同じ判定）─→ 決める（新しいか・続報か）─→ 電文本体で確かめる（訓練・取消でないか）
      ─→ 画像を作る（Chrome で 1080×1350 の JPEG）─→ cards ブランチに置く ─→ Instagram に投稿 ─→ data ブランチに状態と記録
```

| ファイル | 役割 |
|---|---|
| `src/main.mjs` | 1回分の実行の流れ |
| `src/site-core.mjs` | サイト本体から取り出した読み取りと判定（手で書き換えない） |
| `src/decide.mjs` | 何を投稿するかの規則 |
| `src/compose.mjs` / `src/card.html` / `src/render.mjs` | 説明文と画像 |
| `src/jma.mjs` / `src/instagram.mjs` / `src/host.mjs` | 気象庁・Instagram・画像の置き場とのやりとり |
| `src/token.mjs` | 鍵の点検と期限の延長 |
| `.github/workflows/` | 定期実行の設定（5分ごとの投稿、週1回の鍵の点検） |

### 手元で確かめる

```
npm ci
npm test                 # 架空の発表と、にせの Instagram で全体を確かめる（実際には何も投稿しない）
npm run samples          # 画像の見本を out/samples に作る
node test/real-samples.mjs   # 実際の発表（2026年12月）からの見本を out/real に作る
```

Chrome が必要です（`CHROME_PATH` で場所を指定できます）。

### 5分ごとの実行（Cloudflare の時計）

GitHub の定期実行は、遅れたり、とばされたり、新しいリポジトリでは始まらなかったりすることがあります。そこで、Cloudflare の Worker「hinan-watch-cron」（`cron/worker.js`）が5分ごと（毎時 3,8,13,…分・世界標準時）に、手動実行と同じ方法で「自動投稿」を動かします。週1回（月曜 3時19分ごろ・日本時間）は「鍵の点検」も動かします。

- Worker のシークレット `GITHUB_TOKEN`：GitHub のきめ細かい個人用アクセストークン（対象は hinan-watch-bot だけ、権限は Actions の読み取りと書き込みだけ）。期限なし（2026年12月20日に「No expiration」で作り直し）。漏れたおそれがあるときは、GitHub の設定（Fine-grained tokens）で取り消して作り直し、Cloudflare の `GITHUB_TOKEN` に入れ直します。
- 動いているかは、Cloudflare の Worker の画面（Cron Events・ログ）と、GitHub の Actions の実行一覧で確かめられます。
- `node test/cron.check.mjs` で、Worker の動き（5分ごと・週1回・鍵がないとき）を確かめられます。

### サイトの判定を変えたとき

サイト本体（index.html）の判定を変えてアップロードしたら、次で取り込み直します。週1回の「鍵の点検」が、ずれていないかも確かめます。

逆に、このプログラムの方を先に直してサイトのアップロードがまだのときも「判定が違います」と出ます。そのときはサイトをアップロードすれば消えます。公開中のサイトから取り込み直すと古い判定に戻るので、取り込み直さないでください。

```
node tools/sync-site-core.mjs <index.html のパス または https://saigai.hinan.org/>
```

## 出典など

- 災害情報：気象庁 防災情報XML、地震情報。投稿は気象庁の発表をもとに、ひなんウォッチが加工して作成したものです。
- 画像の文字：Noto Sans JP（SIL Open Font License 1.1）。紋の一字は Noto Sans CJK JP の字形をもとにしています。
- 使っている部品：@xmldom/xmldom（MIT）、playwright-core（Apache-2.0）、@fontsource-variable/noto-sans-jp（OFL-1.1）
