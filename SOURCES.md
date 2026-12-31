# 過去にさかのぼって足した分の出典と条件

`README.md` の「約10分ごとに読んだ記録」は 2026-12-27 から（米国は 2026-12-30 から）です。それより前の分は、各機関が公開している過去の公式データをもとに、ひなんウォッチ（https://saigai.hinan.org/ ）が形を直して 2026-12-31 に足しました。**いま出ている警報ではなく、各機関の公式の記録でもありません。** 作成者は、元のデータについて権利を主張しません。

| 配信 | 期間（日本時間） | 出典 | 条件 |
|---|---|---|---|
| `us` | 2025-01-01〜2026-12-30 09:57 | 米国 国立気象局（NWS）の警報。アイオワ州立大学 Iowa Environmental Mesonet の保存データ https://mesonet.agron.iastate.edu/request/gis/watchwarn.phtml | 公有（public domain） |
| `fr` | 2025-01-01〜2026-12-27（2025-10-02 1:00〜10-04 23:05 は元データなし） | Météo-France「Vigilance météorologique archivée」 https://www.data.gouv.fr/datasets/vigilance-meteorologique-archivee （2026-12-31 に取得） | Licence Ouverte / Open Licence 2.0 https://www.etalab.gouv.fr/licence-ouverte-open-licence/ |
| `no` | 2025-01-01〜2026-05-01 9:00 | Based on data from MET Norway（MetAlerts archive） https://api.met.no/weatherapi/metalerts/2.0/documentation | NLOD 2.0 https://data.norge.no/nlod/en/2.0 ／ CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ |
| `it` | 2025-01-01〜2026-12-27 | Presidenza del Consiglio dei Ministri – Dipartimento della Protezione Civile「Bollettini di criticità idrogeologica e idraulica」 https://github.com/pcm-dpc/DPC-Bollettini-Criticita-Idrogeologica-Idraulica （2026-12-31 に取得） | CC BY 4.0 https://creativecommons.org/licenses/by/4.0/deed.it |
| `br` | 2025-01-01〜2026-12-31 16:33 | Instituto Nacional de Meteorologia（INMET）のCAP電文 https://apiprevmet3.inmet.gov.br/avisos/rss （2026-12-31 に取得） | 配信の表示は「public domain」 |
| `tt` | 2025-01-01〜2026-12-27 | Trinidad and Tobago Meteorological Service（TTMS）のCAP電文 https://metproducts.gov.tt/ttms/public/api/feed?type=rss （2026-12-31 に取得） | 配信の表示は「public domain」 |
| `za` | 2025-05-09 15:44〜05-23 15:26、2026-05-11 18:16〜12-31 16:33 | South African Weather Service（SAWS）のCAP電文 https://caps.weathersa.co.za/Home/RssFeed （2026-12-31 に取得） | 配信の表示は「public domain」 |
| `mx` | 2026-07-13 3:00〜2026-12-27 | CONAGUA – Servicio Meteorológico Nacional（SMN）のCAP電文 https://smn.conagua.gob.mx/tools/PHP/feedsmn/cap.php （2026-12-31 に取得） | CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ |
| `ca` | 2026-12-02 9:00〜2026-12-27 | Data Source: Environment and Climate Change Canada（MSC Datamart のCAP電文） https://dd.weather.gc.ca/ （2026-12-31 に取得） | Environment and Climate Change Canada Data Servers End-use Licence https://eccc-msc.github.io/open-data/licence/readme_en/ |

## 手を加えた点と限界
- 共通：国または州×現象ごとにまとめ、地域名は一部だけを残しました。危険度の数字は、ひなんウォッチ独自の目安です。
- 米国：時刻は10分単位に切り上げ。終わりの時刻は、延長や解除のあとの実際の値です。符号（VTEC）の付かない発表（特別気象情報、大気質、雪崩など）と海域、火山は含みません。
- フランス：黄・橙・赤を危険度2・3・4に当てました。沿岸の区分は、その県に当てています。海外の県・地域は含みません。
- ノルウェー：黄・橙・赤を危険度2・3・4に当て、いまの県を地図の区切り（2020年より前の県）に当てました。陸上の気象の警報だけで、洪水・土砂・雪崩（NVE の担当）は含みません。同じ現象の新しい版が出たら、前の版は終わったものとしました。
- イタリア：市民保護局の公報（洪水・土砂・雷雨）だけです。いまの警報（`cap`）は別の機関（空軍気象局、MeteoAlarm 経由）のもので、風・霧・雪などを扱うため、2026-12-27 の前後で種類が変わります。黄・橙・赤を危険度2・3・4に当て、警報の区域を、その区域が含まれる県に当てました。新しい公報が出たら、前の公報は終わったものとしました。
- ブラジル：更新と取り消しの電文には、出た時刻が書かれていません。前後の番号の警報の時刻の間に等間隔で置いて見積もったため、終わりの時刻は最大で半日ほど（まれにそれ以上）ずれることがあります。サーバーのエラーで読めなかった番号が11あります（全体は約7,800）。
- トリニダード・トバゴ：前の発表を指す欄がないため、同じ種類の新しい発表が出たら前のものは終わりとしました。緑（解除）は含みません。地域は海域などの文で書かれているため、国全体として示します。
- 南アフリカ：機関の配信に、2025年6月〜2026年4月の分がありません（警報がなかったという意味ではありません）。州は、電文にある市町村の名前から決めました（ファイル名の略号は担当の事務所で、州ではありません）。番号の前半が同じ電文は同じ警報の続きなので、新しいものが出たら前のものは終わりとしました。電文を読めなかった5通のうち、2026-12-29〜30 の3通は種類と時刻だけを24時間分載せ、残りの2通は載せていません。
- メキシコ：期限が発表より前、または10日より先になっている3通（書きまちがいとみられるもの）は除きました。
- カナダ：利用条件に従い、警報の内容と意図を変えないように、まとめずに1件ずつ英語の原文のまま載せました。「終わった」という知らせは含みません。機関の配信が約30日分のため、それより前はありません。
- ブラジルと南アフリカ：`cap` のもと（WMO のまとめ）に、この2か国の警報が入っていませんでした。2026-12-31 16:33 からは各機関の配信を直接読み、`cap` に入れています。それより前は `br`・`za` を見てください（`cap` に2か国の警報がないのは、出ていなかったという意味ではありません）。

## 形
`README.md` と同じです。`fr`・`no`・`it`・`br`・`tt`・`za`・`mx`・`ca` の中身は、`cap`（世界各国）と同じ形です。
