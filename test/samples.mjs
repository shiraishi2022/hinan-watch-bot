// 画像の見本を作る（架空の発表。実際の災害ではない。画像には「見本（架空）」の印が入る）。  node test/samples.mjs [出力フォルダ]
import path from 'node:path';
import { writeFile, mkdir } from 'node:fs/promises';
import { Core } from '../src/site-core.mjs';
import { decide, plan, emptyState } from '../src/decide.mjs';
import { compose } from '../src/compose.mjs';
import { renderCards } from '../src/render.mjs';
import { atom, entry, warn, quake, ms } from './helpers.mjs';

const out = path.resolve(process.argv[2] || 'out/samples');
const now = ms('2026-12-20T09:30'), T = '2026-12-20T09:';
const sets = {
  dosha: [entry('土砂災害警戒情報', '熊本地方気象台', '熊本県土砂災害警戒情報', '＜概況＞降り続く大雨のため、土砂災害警戒区域等では命に危険が及ぶ土砂災害がいつ発生してもおかしくない非常に危険な状況です。＜とるべき措置＞避難が必要となる危険な状況となっています【警戒レベル４相当情報［土砂災害］】。崖の近くや谷の出口など土砂災害警戒区域等にお住まいの方は、市町村から発令される避難指示などの情報に留意し、少しでも安全な場所への速やかな避難を心がけてください。', T + '10')],
  warn1: [warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', T + '12')],
  hokkaido: [warn('石狩・空知・後志地方', '札幌管区気象台', '石狩地方では、暴風雪に警戒してください。後志地方では、高波に警戒してください。', T + '14')],
  special: [warn('鹿児島県', '鹿児島地方気象台', '【特別警報（大雨）】奄美地方では、土砂災害や低い土地の浸水、河川の増水に最大級の警戒をしてください。', T + '15')],
  river: [entry('指定河川洪水予報', '筑後川河川事務所 福岡管区気象台', '筑後川上流部氾濫危険情報', '【警戒レベル４相当】筑後川上流部では、氾濫危険水位に到達し、氾濫のおそれあり', T + '16')],
  kiroku: [entry('記録的短時間大雨情報', '熊本地方気象台', '熊本県記録的短時間大雨情報', '９時熊本県で記録的短時間大雨　山鹿市付近で約１２０ミリ', T + '18')],
  volcano: [entry('噴火警報・予報', '気象庁', '火山名　桜島　噴火警報（火口周辺）', '＜桜島に火口周辺警報（噴火警戒レベル３、入山規制）を切替＞南岳山頂火口及び昭和火口から概ね２．４ｋｍの範囲で大きな噴石及び火砕流に警戒してください。', T + '19')],
  tsunami: [entry('津波警報・注意報・予報a', '気象庁', '大津波警報・津波警報・津波注意報', '津波警報を発表しました。ただちに避難してください。', T + '20')],
  digest3: [warn('秋田県', '秋田地方気象台', '沿岸では、暴風に警戒してください。', T + '05'), warn('山形県', '山形地方気象台', '庄内では、暴風に警戒してください。', T + '08'), warn('新潟県', '新潟地方気象台', '佐渡では、暴風や高波に警戒してください。', T + '11')],
  digest10: ['青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '新潟県', '富山県', '石川県', '福井県'].map((p, i) => warn(p, p.replace(/県$/, '') + '地方気象台', (i % 2 ? '海岸では、高波に警戒してください。' : '山沿いでは、大雪や暴風雪に警戒してください。'), T + String(10 + i))),
  digest14: ['青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '新潟県', '富山県', '石川県', '福井県', '鳥取県', '島根県', '山口県', '長崎県'].map((p, i) => warn(p, p.replace(/県$/, '') + '地方気象台', '海岸では、暴風や高波に警戒してください。', T + String(10 + i)))
};
const quakes = [quake('20261220091000', '震源・震度情報', '2026-12-20T09:10', { anm: '能登半島沖', en_anm: 'Off Noto Peninsula', cod: '+37.5+137.2-10000/', mag: '6.1', maxi: '5+', int: [{ code: '17', maxi: '5+', city: [{ code: '1720500', maxi: '5+' }] }, { code: '16', maxi: '5-', city: [] }, { code: '15', maxi: '4', city: [] }] })];

const jobs = [], captions = {};
// 架空の発表なので、画像には「見本（架空）」の印を重ねる（sample: true）
function add(name, items, extra) {
  const st = emptyState(now - 3600000), d = decide(items, st, { now }), p = plan(d.cands, d.state, { now });
  for (const post of p.posts) { const c = compose(post, extra); jobs.push({ id: name + (p.posts.length > 1 ? '-' + c.id : ''), card: { ...c.card, sample: true } }); captions[name] = c.caption + '\n\n--- 代替テキスト ---\n' + c.alt; }
}
for (const [name, es] of Object.entries(sets)) add(name, Core.parseAtom(atom(es)), name === 'tsunami' ? { tsunami: { prefSev: { 1: 4, 2: 4, 3: 4, 0: 3, 6: 3, 7: 3 } } } : undefined);
add('quake', Core.parseQuakes(quakes));

await mkdir(out, { recursive: true });
const res = await renderCards(jobs, out);
for (const r of res) console.log(r.id.padEnd(12), (r.bytes / 1024).toFixed(0).padStart(4) + ' KB', JSON.stringify(r.check));
await writeFile(path.join(out, 'captions.txt'), Object.entries(captions).map(([k, v]) => '===== ' + k + ' =====\n' + v).join('\n\n\n'));
