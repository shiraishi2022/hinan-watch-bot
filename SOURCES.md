# 過去にさかのぼって足した分の出典と条件

`README.md` の「約10分ごとに読んだ記録」は 2026-12-27 から（米国は 2026-12-30 から）です。それより前の分は、各機関が公開している過去の公式データをもとに、ひなんウォッチ（https://saigai.hinan.org/ ）が形を直して 2026-12-31 に足しました。**いま出ている警報ではなく、各機関の公式の記録でもありません。** 作成者は、元のデータについて権利を主張しません。

| 配信 | 期間（日本時間） | 出典 | 条件 |
|---|---|---|---|
| `us` | 2025-01-01〜2026-12-30 09:57 | 米国 国立気象局（NWS）の警報。アイオワ州立大学 Iowa Environmental Mesonet の保存データ https://mesonet.agron.iastate.edu/request/gis/watchwarn.phtml | 公有（public domain） |
| `fr` | 2025-01-01〜2026-12-27（2025-10-02 1:00〜10-04 23:05 は元データなし） | Météo-France「Vigilance météorologique archivée」 https://www.data.gouv.fr/datasets/vigilance-meteorologique-archivee （2026-12-31 に取得） | Licence Ouverte / Open Licence 2.0 https://www.etalab.gouv.fr/licence-ouverte-open-licence/ |
| `no` | 2025-01-01〜2026-05-01 9:00 | Based on data from MET Norway（MetAlerts archive） https://api.met.no/weatherapi/metalerts/2.0/documentation | NLOD 2.0 https://data.norge.no/nlod/en/2.0 ／ CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ |

## 手を加えた点と限界
- 共通：国または州×現象ごとにまとめ、地域名は一部だけを残しました。危険度の数字は、ひなんウォッチ独自の目安です。
- 米国：時刻は10分単位に切り上げ。終わりの時刻は、延長や解除のあとの実際の値です。符号（VTEC）の付かない発表（特別気象情報、大気質、雪崩など）と海域、火山は含みません。
- フランス：黄・橙・赤を危険度2・3・4に当てました。沿岸の区分は、その県に当てています。海外の県・地域は含みません。
- ノルウェー：黄・橙・赤を危険度2・3・4に当て、いまの県を地図の区切り（2020年より前の県）に当てました。陸上の気象の警報だけで、洪水・土砂・雪崩（NVE の担当）は含みません。同じ現象の新しい版が出たら、前の版は終わったものとしました。

## 形
`README.md` と同じです。`fr`・`no` の中身は、`cap`（世界各国）と同じ形です。
