// サイトの「過去の日時」で見る、海外の警報の記録を kako-world ブランチに足す（1時間に1回）。
//
// 元にするのは、中継（src/world.mjs・asia.mjs・us.mjs）が約10分ごとに data ブランチへ書いた内容の履歴。新しく取りに行くものはない。
// そのため、動かなかった時間があっても、次に動いたときに履歴から埋まる。中継が止まっていた時間は「記録なし」として残す（警報なしとは区別する）。
//
// 残すのは、再利用が認められていることを確かめた配信だけ（2026-12-30 に、記録と過去の表示についても見直した）
//   世界各国 WMO SWIC：「free for re-use by media or other websites」。条件は、発表した機関を示すこと（記録・過去の表示を禁じる記載はない）
//   カナダ：環境・気候変動省の利用許諾 v2.1。複製・配布・その他の利用を認める。条件は、出典を示し、警報の内容と意図を変えないこと → まとめずに、原文のまま残す
//   韓国 KMA：配信の copyright 欄が public domain ／ 台湾 NCDR：使用規範で、複製・加工・サービスでの提供を認めている。条件は、版権を主張しないこと、公式を装わないこと
//   米国 NWS・USGS：公有
// GDACS・WHO・ウィキペディア・Weathernews などは残さない（条件が違うか、確かめられていない）。
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { gitStore } from './kako.mjs';

const exec = promisify(execFile), MIN = 60000, HOUR = 3600000, DAY = 86400000, JST = 9 * HOUR, pack = JSON.stringify;
export const GAP = 45 * MIN, SRCS = ['cap', 'kr', 'tw', 'us'];   // GAP：これより長く読めなかった間は、記録なしとする（サイトの「古い」の決め方と同じ）
export const dayOf = ms => new Date(ms + JST).toISOString().slice(0, 10), startOf = d => Date.parse(d + 'T00:00:00+09:00'), fileOf = d => d.slice(0, 7) + '/' + d + '.json', minOf = ms => Math.floor((ms - startOf(dayOf(ms))) / MIN);

/** 同じ目印が2回以上あるとき（カナダは1つの発表が、地域ごとに分かれていることがある）は、番号を付けて全部残す */
const uniq = (l, id) => { const n = new Map(); return l.map(i => { const k = id(i), c = (n.get(k) || 0) + 1; n.set(k, c); return [c > 1 ? k + '#' + c : k, i]; }); };
/** 中継の1つのファイルの中身を、記録する形 { 配信: { at, items: [[目印, 中身]…] } } にする。読めなかった回・古い回は入れない */
export function observe(name, b) {
  const o = {}; if (!b) return o;
  if (name === 'world.json' && b.at && !b.err && Array.isArray(b.items) && b.at - b.upd <= 3 * GAP) o.cap = { at: b.at, items: uniq(b.items.map(({ src, ...i }) => i), i => i.id), cover: b.cover };
  if (name === 'asia.json') {
    if (b.kr && b.kr.at && !b.kr.err) o.kr = { at: b.kr.at, items: uniq(b.kr.items, i => i.ev + '|' + i.areas.join('.')) };
    if (b.tw && b.tw.at && !b.tw.err) o.tw = { at: b.tw.at, items: uniq(b.tw.items.map(({ url, ...i }) => i), i => i.id) };   // 1件ごとのリンクは、あとで開けなくなるので残さない
  }
  if (name === 'us.json' && b.at && !b.err) o.us = { at: b.at, items: b.items.map(i => [i.st + '|' + i.ev, i]).concat((b.volc || []).map(v => ['v' + v.vnum, v])) };
  return o;
}

/** 1日分：x は出てきた警報の中身 [配信, 目印, 中身]、b は0時の状態（x の番号）、c は変化 [0時からの分, 出たもの, 消えたもの]、ok は配信ごとの記録がある時間 [始め, 終わり]（分） */
const blank = d => ({ v: 1, d, ok: {}, b: [], c: [], x: [] });
export function stateAt(day, min = 1440) { const on = new Set(day.b); for (const [m, add, del] of day.c) { if (m > min) break; for (const i of del) on.delete(i); for (const i of add) on.add(i); } return on; }

export class Book {   // 日のファイルを順に作る。days に、変わった日だけが入る
  constructor(day = null, last = {}) { this.day = day; this.prev = null; this.last = { ...last }; this.days = new Map(); this.load(); }
  load() { this.ids = new Map(); this.on = new Map(); if (!this.day) return; this.day.x.forEach((v, i) => this.ids.set(pack(v), i)); for (const i of stateAt(this.day)) { const [s, k] = this.day.x[i]; this.on.set(s + '\n' + k, i); } }
  id(v) { const k = pack(v); let i = this.ids.get(k); if (i == null) { i = this.day.x.length; this.day.x.push(v); this.ids.set(k, i); } return i; }
  open(d) {   // 日をまたいだら、前の日の終わりの状態を、新しい日の0時の状態にする
    if (this.day && this.day.d >= d) return; const old = this.day, keep = [...this.on.values()].map(i => old.x[i]); this.prev = old; this.day = blank(d); this.load(); for (const v of keep) { const i = this.id(v); this.day.b.push(i); this.on.set(v[0] + '\n' + v[1], i); }
  }
  add(s, { at, items }) {
    if (at <= (this.last[s] || 0)) return false; const d = dayOf(at), was = this.last[s] || 0, linked = was && at - was <= GAP;
    this.open(d); const p = this.prev; if (linked && p && p.d === dayOf(was) && p.d < d && p.ok[s]) { p.ok[s].at(-1)[1] = 1439; this.days.set(p.d, p); }   // 日をまたいで続けて読めているときは、前の日を最後まで記録ありとする
    const D = this.day, late = D.d > d, m = late ? 0 : Math.max(minOf(at), D.c.length ? D.c.at(-1)[0] : 0), r = D.ok[s] = D.ok[s] || [], next = new Map(items.map(([k, v]) => [s + '\n' + k, this.id([s, k, v])])), add = [], del = [];
    if (linked && r.length) r.at(-1)[1] = Math.max(r.at(-1)[1], m); else r.push([linked && dayOf(was) < D.d ? 0 : m, m]);
    for (const [k, i] of this.on) if (k.startsWith(s + '\n') && next.get(k) !== i) { del.push(i); this.on.delete(k); }
    for (const [k, i] of next) if (this.on.get(k) !== i) { add.push(i); this.on.set(k, i); }
    if (add.length || del.length) { const z = D.c.at(-1); if (z && z[0] === m) { z[1] = z[1].filter(i => !del.includes(i)).concat(add); z[2] = [...new Set(z[2].concat(del))].filter(i => !z[1].includes(i)); } else D.c.push([m, add, del]); }
    this.last[s] = at; this.days.set(D.d, D); return true;
  }
}

const README = (from, to) => `# 海外の公式の警報の記録（サイトの「過去の日時」用）

ひなんウォッチ（https://saigai.hinan.org/ ）が約10分ごとに読んだ海外の公式の警報を、日ごとに残したものです。${from} から ${to} まで。\`src/kako-world.mjs\` が1時間に1回足します。
**過去の記録で、いま出ている警報ではありません。** 各機関の公式の記録でもありません。抜けや遅れがあります。危険度の数字は、ひなんウォッチ独自の目安を含みます。

## 出典と条件（このブランチの内容について、作成者は権利を主張しません）
- 世界各国：世界気象機関（WMO）荒天情報センター（https://severeweather.wmo.int/ ）がまとめた、各国の気象機関などの警報。発表した機関の名前は \`index.json\` の \`cover\` にあります。使うときは、発表した機関を示してください。
- カナダ：Contains information licenced under the Data Server End-use Licence of Environment and Climate Change Canada（https://eccc-msc.github.io/open-data/licence/readme_en/ ）。警報の内容と意図は変えられません。
- 韓国：気象庁（KMA）。台湾：国家災害防救科技中心「民生示警公開資料平台」（NCDR）と発表機関。米国：国立気象局（NWS）、地質調査所（USGS）。

## 形
- \`年-月/年-月-日.json\`（日本時間の1日分）：\`x\` は出てきた警報［配信, 目印, 中身］、\`b\` は0時の状態（\`x\` の番号）、\`c\` は変化［0時からの分, 出たもの, 消えたもの］、\`ok\` は配信ごとの、記録がある時間［始め, 終わり］（分）。\`ok\` に入らない時間は、警報がなかったのではなく、記録がありません。
- 配信：\`cap\` は世界各国、\`kr\` は韓国、\`tw\` は台湾、\`us\` は米国。
- \`index.json\`：日の一覧、最後に読んだ時刻、各国の発表機関。
`;

/** obs：[[ファイル名, 中身]…]（古い順）。返すのは、したことのまとめ */
export async function run(now, store, source, { log = console.log, force = false } = {}) {
  const ix = JSON.parse(await store.read('index.json') || 'null') || { v: 1, days: [], upd: 0, last: {}, run: 0, cover: {} };
  if (!force && Math.floor(now / HOUR) === Math.floor(ix.run / HOUR)) return { due: false };
  const d0 = ix.days.at(-1), book = new Book(d0 ? JSON.parse(await store.read(fileOf(d0))) : null, ix.last), seen = Object.values(ix.last); let n = 0;
  const list = []; for await (const [name, b] of source(seen.length ? Math.min(...seen.filter(t => ix.upd - t < DAY)) : 0)) for (const [s, o] of Object.entries(observe(name, b))) if (o.at > (ix.last[s] || 0) && o.at <= now + 5 * MIN) list.push([s, o]);
  list.sort((a, b) => a[1].at - b[1].at);
  for (const [s, o] of list) if (book.add(s, o)) { n++; if (o.cover) for (const c in o.cover) ix.cover[c] = o.cover[c]; }
  if (!n) { log('海外の記録：足すものがありません'); return { due: true, n: 0, days: [] }; }
  const files = new Map(); for (const [d, v] of book.days) files.set(fileOf(d), pack(v)); const days = [...new Set(ix.days.concat([...book.days.keys()]))].sort(), grew = days.length !== ix.days.length;
  Object.assign(ix, { days, last: book.last, upd: Math.max(...Object.values(book.last)), run: now }); files.set('index.json', pack(ix)); if (grew) files.set('README.md', README(days[0], days.at(-1)));
  await store.commit(files, '海外の警報の記録（自動）'); return { due: true, n, days: [...book.days.keys()], kb: Math.round([...files.values()].reduce((a, s) => a + Buffer.byteLength(s), 0) / 1024) };
}

/** data ブランチの履歴から、中継の内容を古い順に取り出す */
export const history = ({ cwd = '.', remote = 'origin', now = Date.now() } = {}) => async function* (since) {
  const git = async (...a) => (await exec('git', a, { cwd, maxBuffer: 1 << 28 })).stdout, names = ['world.json', 'asia.json', 'us.json'];
  await git('fetch', '--quiet', '--no-filter', '--shallow-since=' + Math.floor(((since || now - 30 * DAY) - HOUR) / 1000), remote, 'data');   // 前回の続きから（はじめてのときは30日分）。kako の処理が「中身を落とさない」設定を残すことがあるので、ここでは中身も落とす
  const seen = new Set(), commits = (await git('log', '--reverse', '--format=%H', 'FETCH_HEAD', '--', ...names)).split('\n').filter(Boolean);
  for (const c of commits) for (const l of (await git('ls-tree', c, '--', ...names)).split('\n').filter(Boolean)) {
    const [, , id, name] = l.split(/\s+/); if (seen.has(id)) continue; seen.add(id); let b = null; try { b = JSON.parse(await git('cat-file', 'blob', id)); } catch (e) { continue; } yield [name, b];
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { const r = await run(Date.now(), await gitStore({ branch: 'kako-world', create: true }), history(), { force: process.argv.includes('--force') }); console.log(r.due ? `海外の記録：${r.n}回分を足した ${r.days.join(' ')}${r.kb ? '（' + r.kb + 'KB）' : ''}` : '海外の記録：この時間の分は足してあります'); }
  catch (e) { console.log('::warning::海外の警報の記録を足せませんでした（' + e.message + '）。次の実行でやり直します'); process.exitCode = 1; }
}
