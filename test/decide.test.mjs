// 「何を投稿するか」の決め方のテスト（架空の発表を使う）
import test from 'node:test';
import assert from 'node:assert/strict';
import { Core } from '../src/site-core.mjs';
import { decide, plan, commit, emptyState, areaOf, phenomena, policy } from '../src/decide.mjs';
import { atom, entry, warn, quake, ms } from './helpers.mjs';

const D = '2026-12-20T';
const parse = es => Core.parseAtom(atom(es));
// 1回分の実行をまねる：決める → まとめる → 全部「投稿できた」ことにする
function step(items, state, now, cfg) {
  const d = decide(items, state, { now, cfg }), p = plan(d.cands, d.state, { now, cfg });
  for (const post of p.posts) { for (const c of post.cands) commit(d.state, c, now); d.state.posts.push(now); }
  return { state: d.state, posts: p.posts, held: p.held, notes: d.notes, deferred: d.deferred };
}
const why = (r, w) => r.notes.filter(n => n.why === w).length;

test('読み取り：サイトと同じ判定で危険度が付く', () => {
  const it = parse([warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '09:00'), warn('東京都', '気象庁', '東京地方では、強風に注意してください。', D + '09:00'),
    entry('土砂災害警戒情報', '熊本地方気象台', '熊本県土砂災害警戒情報', '＜概況＞非常に危険な状況です。', D + '09:00')]);
  assert.deepEqual(it.map(i => [i.cat, i.sev]), [['warn', 3], ['warn', 2], ['rain', 4]]);
  assert.equal(areaOf(it[0]), '石川県'); assert.deepEqual(phenomena(it[0]), ['高波']);
});

test('動かし始める前から出ている警報は投稿しない。そのあとの続報も投稿しない', () => {
  const start = ms(D + '09:00');
  const a = warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '06:00'), b = warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。加賀では、強風に注意してください。', D + '09:20');
  let r = step(parse([a]), emptyState(start), start);
  assert.equal(r.posts.length, 0);
  r = step(parse([a, b]), r.state, ms(D + '09:25'));
  assert.equal(r.posts.length, 0); assert.equal(why(r, 'followup'), 1);
});

test('新しく出た警報は投稿する。同じ内容の続報は投稿しない', () => {
  const start = ms(D + '08:00'), a = warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '09:00'), b = warn('石川県', '金沢地方気象台', '能登では、引き続き高波に警戒してください。', D + '11:00');
  let r = step(parse([a]), emptyState(start), ms(D + '09:05'));
  assert.equal(r.posts.length, 1); assert.equal(r.posts[0].cands[0].why, 'onset'); assert.equal(r.posts[0].level, 3);
  r = step(parse([a]), r.state, ms(D + '09:10')); assert.equal(r.posts.length, 0);          // 同じものをもう一度見ても投稿しない
  r = step(parse([a, b]), r.state, ms(D + '11:05')); assert.equal(r.posts.length, 0); assert.equal(why(r, 'followup'), 1);
});

test('警戒する現象が増えたら投稿する（ただし前の投稿から1時間以内は投稿しない）', () => {
  const start = ms(D + '08:00'), a = warn('新潟県', '新潟地方気象台', '佐渡では、暴風に警戒してください。', D + '09:00');
  const soon = warn('新潟県', '新潟地方気象台', '佐渡では、暴風や高波に警戒してください。', D + '09:30'), later = warn('新潟県', '新潟地方気象台', '佐渡では、暴風や高波に警戒してください。上越では、大雪に警戒してください。', D + '10:30');
  let r = step(parse([a]), emptyState(start), ms(D + '09:05'));
  r = step(parse([a, soon]), r.state, ms(D + '09:35')); assert.equal(r.posts.length, 0);
  r = step(parse([a, soon, later]), r.state, ms(D + '10:35')); assert.equal(r.posts.length, 1); assert.equal(r.posts[0].cands[0].why, 'added');
});

test('特別警報に上がったらすぐ投稿する', () => {
  const start = ms(D + '08:00'), a = warn('鹿児島県', '鹿児島地方気象台', '奄美地方では、土砂災害に警戒してください。', D + '09:00'), b = warn('鹿児島県', '鹿児島地方気象台', '【特別警報（大雨）】奄美地方では、土砂災害に最大級の警戒をしてください。', D + '09:20');
  let r = step(parse([a]), emptyState(start), ms(D + '09:05'));
  r = step(parse([a, b]), r.state, ms(D + '09:25'));
  assert.equal(r.posts.length, 1); assert.equal(r.posts[0].level, 5); assert.equal(r.posts[0].cands[0].why, 'raised');
});

test('解除されたあとに、また出たら投稿する', () => {
  const start = ms(D + '06:00'), a = warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '07:00'), off = warn('石川県', '金沢地方気象台', '能登では、高波に注意してください。', D + '12:00'), again = warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '18:00');
  let r = step(parse([a]), emptyState(start), ms(D + '07:05')); assert.equal(r.posts.length, 1);
  r = step(parse([a, off]), r.state, ms(D + '12:05')); assert.equal(r.posts.length, 0); assert.equal(Object.keys(r.state.ep).length, 0);
  r = step(parse([a, off, again]), r.state, ms(D + '18:05')); assert.equal(r.posts.length, 1);
  r = step(parse([a, off, again]), r.state, ms(D + '18:10')); assert.equal(r.posts.length, 0);   // 解除の発表を見直しても、状況の記録は消えない
  assert.equal(Object.keys(r.state.ep).length, 1);
});

test('投稿する前に解除されていたら投稿しない', () => {
  const start = ms(D + '06:00');
  const r = step(parse([warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '07:00'), warn('石川県', '金沢地方気象台', '警報を解除します。能登では、高波に注意してください。', D + '07:20')]), emptyState(start), ms(D + '07:25'));
  assert.equal(r.posts.length, 0); assert.equal(why(r, 'lifted-before-post'), 1);
});

test('同じ地域の発表がたまっていたら、最新の文面で1件にまとめる', () => {
  const start = ms(D + '06:00');
  const r = step(parse([warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '07:00'), warn('石川県', '金沢地方気象台', '能登では、暴風や高波に警戒してください。', D + '07:20')]), emptyState(start), ms(D + '07:25'));
  assert.equal(r.posts.length, 1); assert.equal(r.posts[0].cands[0].ids.length, 2); assert.match(r.posts[0].cands[0].item.text, /暴風や高波/);
});

test('古くなった発表は投稿しない（そのあとの続報も投稿しない）', () => {
  const start = ms(D + '06:00'), a = warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '07:00'), b = warn('石川県', '金沢地方気象台', '能登では、引き続き高波に警戒してください。', D + '10:00');
  let r = step(parse([a]), emptyState(start), ms(D + '09:30')); assert.equal(r.posts.length, 0); assert.equal(why(r, 'too-old'), 1);
  r = step(parse([a, b]), r.state, ms(D + '10:05')); assert.equal(r.posts.length, 0);
});

test('注意報・竜巻注意情報・海上警報は投稿しない', () => {
  const start = ms(D + '06:00');
  const r = step(parse([warn('東京都', '気象庁', '東京地方では、強風に注意してください。', D + '07:00'), entry('竜巻注意情報', '気象庁', '千葉県竜巻注意情報', '千葉県北西部は、竜巻などの激しい突風が発生しやすい気象状況になっています。', D + '07:00'),
    entry('地方海上警報', '函館地方気象台', '函館海上気象', '海上暴風警報　津軽海峡では、暴風に警戒してください。', D + '07:00')]), emptyState(start), ms(D + '07:05'));
  assert.equal(r.posts.length, 0);
  const marine = parse([entry('地方海上警報', '函館地方気象台', '函館海上気象', '海上暴風警報　津軽海峡では、暴風に警戒してください。', D + '07:00')]);
  assert.equal(marine[0].sev, 3);   // サイトでは危険度3だが、投稿の対象からは外している
  assert.equal(step(marine, emptyState(start), ms(D + '07:05'), { excludeCats: [] }).posts.length, 1);   // 設定で外さなければ投稿される
});

test('訓練と書かれた発表は投稿しない', () => {
  const start = ms(D + '06:00');
  const r = step(parse([entry('津波警報・注意報・予報a', '気象庁', '大津波警報・津波警報・津波注意報', 'これは訓練です。津波警報を発表しました。', D + '07:00')]), emptyState(start), ms(D + '07:05'));
  assert.equal(r.posts.length, 0); assert.equal(why(r, 'drill'), 1);
});

test('同じ発表が2つの形式で届いても1件として扱う', () => {
  const start = ms(D + '06:00');
  const r = step(parse([entry('気象特別警報・警報・注意報', '金沢地方気象台', '石川県気象警報・注意報', '能登では、高波に警戒してください。', D + '07:00'), entry('気象警報・注意報（Ｈ２７）', '金沢地方気象台', '石川県気象警報・注意報', '能登では、高波に警戒してください。', D + '07:00')]), emptyState(start), ms(D + '07:05'));
  assert.equal(r.posts.length, 1); assert.equal(r.posts[0].type, 'single');
});

test('同じ種類・同じ危険度の発表が重なったら、1つの投稿にまとめる', () => {
  const start = ms(D + '06:00');
  const r = step(parse([warn('秋田県', '秋田地方気象台', '沿岸では、暴風に警戒してください。', D + '07:00'), warn('山形県', '山形地方気象台', '庄内では、暴風に警戒してください。', D + '07:02'), warn('新潟県', '新潟地方気象台', '佐渡では、暴風に警戒してください。', D + '07:03'),
    warn('鹿児島県', '鹿児島地方気象台', '【特別警報（大雨）】奄美地方では、土砂災害に最大級の警戒をしてください。', D + '07:04'), entry('土砂災害警戒情報', '熊本地方気象台', '熊本県土砂災害警戒情報', '＜概況＞非常に危険な状況です。', D + '07:04')]), emptyState(start), ms(D + '07:05'));
  assert.deepEqual(r.posts.map(p => [p.type, p.level, p.cands.length]), [['single', 5, 1], ['single', 4, 1], ['digest', 3, 3]]);   // 危険度の高い順
});

test('1回の実行・1日の投稿数に上限がある。入りきらない分は次の実行に回る', () => {
  const start = ms(D + '06:00');
  const many = ['熊本県', '大分県', '宮崎県', '福岡県', '佐賀県', '長崎県'].map((p, i) => entry('記録的短時間大雨情報', p.replace('県', '') + '地方気象台', p + '記録的短時間大雨情報', '７時' + p + 'で記録的短時間大雨', D + '07:0' + i));
  let r = step(parse(many), emptyState(start), ms(D + '07:10'), { maxPerRun: 4 });
  assert.equal(r.posts.length, 4); assert.equal(r.held.length, 2);
  r = step(parse(many), r.state, ms(D + '07:15'), { maxPerRun: 4 }); assert.equal(r.posts.length, 2); assert.equal(r.held.length, 0);
  r = step(parse(many), r.state, ms(D + '07:20'), { maxPerRun: 4 }); assert.equal(r.posts.length, 0);
  const d = decide(parse(many), emptyState(start), { now: ms(D + '07:10') });
  assert.equal(plan(d.cands, { posts: Array(39).fill(ms(D + '07:00')) }, { now: ms(D + '07:10') }).posts.length, 1);   // 1日40件まで
  assert.equal(plan(d.cands, { posts: [] }, { now: ms(D + '07:10'), quotaLeft: 0 }).posts.length, 0);                  // Instagram 側の残りがなければ投稿しない
});

test('記録的短時間大雨情報は、同じ県について2時間に1回', () => {
  const start = ms(D + '06:00'), k = (t, w) => entry('記録的短時間大雨情報', '熊本地方気象台', '熊本県記録的短時間大雨情報', w, D + t);
  const a = k('07:00', '７時熊本県で記録的短時間大雨　山鹿市付近で約１２０ミリ'), b = k('07:40', '７時４０分熊本県で記録的短時間大雨　菊池市付近で約１２０ミリ'), c = k('09:30', '９時３０分熊本県で記録的短時間大雨　阿蘇市付近で約１２０ミリ');
  let r = step(parse([a]), emptyState(start), ms(D + '07:05')); assert.equal(r.posts.length, 1);
  r = step(parse([a, b]), r.state, ms(D + '07:45')); assert.equal(r.posts.length, 0);
  r = step(parse([a, b, c]), r.state, ms(D + '09:35')); assert.equal(r.posts.length, 1);
});

test('指定河川洪水予報：危険度が上がるたびに投稿し、解除で終わる', () => {
  const start = ms(D + '06:00'), k = (t, head, w) => entry('指定河川洪水予報', '筑後川河川事務所 福岡管区気象台', head, w, D + t);
  const a = k('07:00', '筑後川上流部氾濫警戒情報', '【警戒レベル３相当】筑後川上流部では、避難判断水位に到達し、今後、氾濫危険水位に到達する見込み'), b = k('08:00', '筑後川上流部氾濫危険情報', '【警戒レベル４相当】筑後川上流部では、氾濫危険水位に到達し、氾濫のおそれあり'), c = k('12:00', '筑後川上流部氾濫注意情報解除', '【警戒レベル２相当情報解除】筑後川上流部では、氾濫注意水位を下回る');
  assert.deepEqual(parse([a, b, c]).map(i => i.sev), [3, 4, 1]);
  assert.equal(policy(parse([a])[0]).key, policy(parse([b])[0]).key);   // 見出しが変わっても同じ川として扱う
  let r = step(parse([a]), emptyState(start), ms(D + '07:05')); assert.equal(r.posts[0].level, 3);
  r = step(parse([a, b]), r.state, ms(D + '08:05')); assert.equal(r.posts[0].level, 4);
  r = step(parse([a, b, c]), r.state, ms(D + '12:05')); assert.equal(r.posts.length, 0); assert.equal(Object.keys(r.state.ep).length, 0);
});

test('津波：警報・注意報の発表と切り替えは投稿する。観測値などの続報と、解除は投稿しない', () => {
  const start = ms(D + '06:00'), T = (t, w) => entry('津波警報・注意報・予報a', '気象庁', '大津波警報・津波警報・津波注意報', w, D + t);
  const a = T('07:03', '津波警報を発表しました。ただちに避難してください。'), info = entry('津波情報a', '気象庁', '各地の満潮時刻・津波到達予想時刻に関する情報', '津波警報が発表されています。', D + '07:05');
  const b = T('07:30', '津波警報を切り替えました。'), off = entry('津波警報・注意報・予報a', '気象庁', '津波予報', '津波警報・注意報を解除しました。', D + '13:00');
  let r = step(parse([a, info]), emptyState(start), ms(D + '07:06')); assert.equal(r.posts.length, 1); assert.equal(r.posts[0].level, 4);
  r = step(parse([a, info, b]), r.state, ms(D + '07:35')); assert.equal(r.posts.length, 1);
  r = step(parse([a, info, b, off]), r.state, ms(D + '13:05')); assert.equal(r.posts.length, 0); assert.equal(r.state.ep.tsunami, undefined);
});

test('地震：震度5弱以上を1回だけ投稿する。震度速報だけの間は、震源の情報を10分まで待つ', () => {
  const start = ms(D + '06:00'), int = [{ code: '17', maxi: '5+', city: [] }];
  const flash = Core.parseQuakes([quake('20261220091000', '震度速報', D + '09:10', { maxi: '5+', int })]);
  const full = Core.parseQuakes([quake('20261220091000', '震度速報', D + '09:10', { maxi: '5+', int, ctt: '1' }), quake('20261220091000', '震源・震度情報', D + '09:10', { anm: '能登半島沖', cod: '+37.5+137.2-10000/', mag: '6.1', maxi: '5+', int, ctt: '2' })]);
  let r = step(flash, emptyState(start), ms(D + '09:13')); assert.equal(r.posts.length, 0); assert.equal(r.deferred.length, 1);
  const waited = step(flash, r.state, ms(D + '09:21')); assert.equal(waited.posts.length, 1);   // 10分待っても出なければ、あるだけで投稿
  r = step(full, r.state, ms(D + '09:16')); assert.equal(r.posts.length, 1); assert.equal(r.posts[0].level, 4); assert.equal(r.posts[0].cands[0].item.anm, '能登半島沖');
  r = step(full, r.state, ms(D + '09:21')); assert.equal(r.posts.length, 0);
  const up = Core.parseQuakes([quake('20261220091000', '震源・震度情報', D + '09:10', { anm: '能登半島沖', mag: '6.1', maxi: '6+', int: [{ code: '17', maxi: '6+', city: [] }] })]);
  r = step(up, r.state, ms(D + '09:40')); assert.equal(r.posts.length, 1); assert.equal(r.posts[0].cands[0].why, 'update'); assert.equal(r.posts[0].level, 5);
});

test('震度4以下の地震と、海外の地震は投稿しない', () => {
  const start = ms(D + '06:00');
  const q = Core.parseQuakes([quake('20261220091000', '震源・震度情報', D + '09:10', { anm: '茨城県南部', mag: '4.5', maxi: '4', int: [{ code: '08', maxi: '4', city: [] }] }), quake('20261220092000', '遠地地震に関する情報', D + '09:20', { anm: 'アリューシャン列島', mag: '7.8' })]);
  assert.deepEqual(q.map(i => [i.sev, i.region]), [[2, 'jp'], [3, 'world']]);
  assert.equal(step(q, emptyState(start), ms(D + '09:30')).posts.length, 0);
});

test('噴火警報：レベル3以上への引き上げを投稿する', () => {
  const start = ms(D + '06:00');
  const r = step(parse([entry('噴火警報・予報', '気象庁', '火山名　桜島　噴火警報（火口周辺）', '＜桜島に火口周辺警報（噴火警戒レベル３、入山規制）を切替＞南岳山頂火口及び昭和火口から概ね２．４ｋｍの範囲で大きな噴石及び火砕流に警戒してください。', D + '07:00'),
    entry('噴火に関する火山観測報', '気象庁', '火山名　桜島　噴火に関する火山観測報', '火山名　桜島　噴火に関する火山観測報', D + '07:01')]), emptyState(start), ms(D + '07:05'));
  assert.equal(r.posts.length, 1); assert.equal(r.posts[0].level, 3); assert.equal(areaOf(r.posts[0].cands[0].item), '桜島');
});

test('古い記録は片づけられる', () => {
  const start = ms('2026-12-01T06:00'), a = warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', '2026-12-01T07:00');
  let r = step(parse([a]), emptyState(start), ms('2026-12-01T07:05'));
  assert.equal(Object.keys(r.state.seen).length, 1);
  r = step([], r.state, ms('2026-12-20T07:05'));
  assert.equal(Object.keys(r.state.seen).length, 0); assert.equal(Object.keys(r.state.ep).length, 0); assert.equal(r.state.posts.length, 0);
});

test('土砂災害警戒情報の「全警戒解除」はレベル4と数えず、そのあとの新たな発表を続報として落とさない', () => {
  const H = '熊本県レベル４土砂災害危険警報', off = '熊本地方気象台';
  const on = (t, x) => Core.parseAtom(atom([entry('土砂災害警戒情報', off, H, x, t)]));
  const lift = '＜全警戒解除＞ レベル４土砂災害危険警報を発表している地域はありません。';
  assert.equal(on(D + '09:00', '＜概況＞非常に危険な状況です。')[0].sev, 4);
  assert.equal(on(D + '12:00', lift)[0].sev, 1);
  let st = emptyState(ms(D + '08:00'));
  const step = (t, x, now) => { const r = decide(on(t, x), st, { now: ms(now) }); st = r.state; for (const c of r.cands) commit(st, c, ms(now)); return r.cands.length; };
  assert.equal(step(D + '09:00', '＜概況＞非常に危険な状況です。', D + '09:02'), 1);
  assert.equal(step(D + '12:00', lift, D + '12:02'), 0);
  assert.equal(step(D + '15:00', '＜概況＞再び非常に危険な状況です。', D + '15:02'), 1);
});
