// サイトの「過去の日時」（カレンダー）で見る記録を、1時間に1回、kako ブランチに足す。
//
//   気象庁のフィード → まだ足していない警報・注意報の電文（VPWW55〜61）の本体を読む → 市区町村ごとの状態の移り変わりに直す
//   → 年-月/年-月-日.json（日ごと）、index.json（日ごとの最大）、eq/（震度4以上の地震）を書き換えて kako ブランチに足す
//
// ・2020-11-27〜2026-12-24 の分は DMDATA.JP の電文からまとめて作った。その続きを、同じ形・同じ決め方で足していく。
// ・どこまで足したかは、kako ブランチの meta.json に、記録と同じコミットで残す（片方だけ進むことがない）。
// ・止まっていた間の分も、気象庁のフィード（約7日分）に残っていれば、次に動いたときに古い順に埋める。
//   一度に読み切れないときは途中まで足し、残りは次の5分後の実行で続ける。
// ・遅れて届いた電文は、その時刻まで戻して足し直す。
// ・読んだ電文の本体は warn/日付/時分秒.tar.xz にまとめ、tools/archive-branch.sh が archive-年-月 ブランチに足す
//   （気象庁のサイトからは約7日で消えるため。あとから作り直せるようにしておく）。
// ・投稿の処理とは別で、失敗しても投稿には影響しない。日付と時刻はすべて日本時間。
import path from 'node:path';
import { mkdir, mkdtemp, rm, writeFile, stat } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { DOMParser } from '@xmldom/xmldom';
import { get, FEED, QUAKE_LIST } from './jma.mjs';

const exec = promisify(execFile);
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const LIMITS = { perRun: 420, budgetMs: 170000, parallel: 4, tries: 6, slackMs: 3 * HOUR, keepNamesMs: 6 * HOUR };
const NAME = /^\d{14}_\d+_(VPWW5[5-9]|VPWW6[01])_\d+\.xml$/, DATA = 'https://www.data.jma.go.jp/developer/xml/data/';

const jst = ms => new Date(ms + 9 * HOUR).toISOString();
export const dayOf = ms => jst(ms).slice(0, 10);
const startOf = day => Date.parse(day + 'T00:00:00+09:00'), nextDay = day => dayOf(startOf(day) + DAY + HOUR), minOf = ms => Math.floor((ms - startOf(dayOf(ms))) / MIN);
const fileOf = day => day.slice(0, 7) + '/' + day + '.json', fname = u => u.split('/').pop(), pack = o => JSON.stringify(o);

/* ---- 電文を読む ---- */
/** どの電文（種類別に分かれている）が、その警報・注意報を受け持つか */
export const typeOf = kind => /土砂/.test(kind) ? 'VPWW56' : /高潮/.test(kind) ? 'VPWW57' : /大雨/.test(kind) ? 'VPWW55' : /暴風|強風|風雪/.test(kind) ? 'VPWW58' : /波浪/.test(kind) ? 'VPWW59' : /大雪/.test(kind) ? 'VPWW60' : 'VPWW61';
export const levelOf = n => /特別警報/.test(n) ? 5 : /危険警報/.test(n) ? 4 : /警報/.test(n) ? 3 : /注意報/.test(n) ? 2 : 0;
const kids = (el, tag) => Array.from(el.childNodes).filter(x => x.nodeType === 1 && x.localName === tag);
const text = (el, tag) => { const x = el && kids(el, tag)[0]; return x ? x.textContent.trim() : ''; };
const first = (doc, tag) => { const x = doc.getElementsByTagName(tag)[0]; return x ? x.textContent.trim() : ''; };

/** 送信時刻をいちばん近い分に直す（まとめて作った分と同じ決め方。ちょうど30秒のときは偶数の分） */
const nearMin = ms => { const x = ms / MIN, r = Math.round(x); return (x % 1 === 0.5 && r % 2 ? r - 1 : r) * MIN; };

/** 1通の電文 → { t：記録に使う時刻（分）, sent：送信時刻, type, areas：[[市町村コード, 名前, [出ている警報・注意報]]…] }。訓練・試験・取消は null */
export function parseBulletin(xml, name) {
  const type = (NAME.exec(name) || [])[1] || '', doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (first(doc, 'Status') !== '通常' || first(doc, 'InfoType') === '取消') return null;
  const sent = Date.parse(first(doc, 'DateTime')), t = nearMin(sent), areas = [];
  if (!type || !Number.isFinite(t)) throw new Error('電文の形が違います（' + name + '）');
  for (const w of Array.from(doc.getElementsByTagName('Warning'))) {
    if (!/（市町村等）$/.test(w.getAttribute('type') || '')) continue;
    for (const it of kids(w, 'Item')) {
      const a = kids(it, 'Area')[0], code = text(a, 'Code'); if (!/^\d{7}$/.test(code)) continue;
      const ks = []; for (const k of kids(it, 'Kind')) { const n = text(k, 'Name'); if (n && levelOf(n) && !/解除/.test(n + text(k, 'Status')) && !ks.includes(n)) ks.push(n); }
      areas.push([code, text(a, 'Name'), ks]);
    }
  }
  if (!areas.length) throw new Error('市町村の欄がありません（' + name + '）');
  return { t, sent, type, name, areas };
}

/* ---- 日ごとの記録 ---- */
const put = (st, groups) => { for (const [ks, cs] of groups) for (const c of cs) { if (ks.length) st.set(c, ks); else st.delete(c); } };
const group = list => { const m = new Map(); for (const [c, ks] of list) { const k = ks.join(); if (!m.has(k)) m.set(k, [ks, []]); m.get(k)[1].push(c); } return [...m.values()].map(([ks, cs]) => [ks, cs.sort((a, b) => a - b)]); };
export const endState = day => { const st = new Map(); put(st, day.b); for (const [, g] of day.c) put(st, g); return st; };
/** その日の最大の危険度と、危険度4以上になった市区町村の数 */
export function summary(day, kinds) {
  const mx = new Map(), see = g => { for (const [ks, cs] of g) for (const c of cs) mx.set(c, Math.max(mx.get(c) || 0, ...ks.map(k => kinds[k][1]))); };
  see(day.b); for (const [, g] of day.c) see(g);
  const v = [...mx.values()]; return [Math.max(0, ...v), v.filter(x => x >= 4).length];
}

/**
 * 電文を時刻順に足す。from より前の記録はそのまま残し、from から後ろを書き直す。
 * @param days  Map（日付 → { d, b, c }）。from の日か、その前日が入っていること。書き換えて、増えた日も足す
 * @param list  parseBulletin の結果（from 以降の全部）
 */
export function replay(days, list, ix, from, until) {
  const kinds = ix.kinds, idx = new Map(kinds.map((k, i) => [k[0], i])), changed = new Set();
  const kindNo = n => { if (!idx.has(n)) { idx.set(n, kinds.length); kinds.push([n, levelOf(n)]); } return idx.get(n); };
  const d0 = dayOf(from), m0 = minOf(from); let day = d0, cur = days.get(d0), st;
  if (cur) { cur = { d: d0, b: cur.b, c: cur.c.filter(c => c[0] < m0) }; st = endState(cur); }
  else { const p = days.get(dayOf(startOf(d0) - HOUR)); if (!p) throw new Error('前の日の記録がありません（' + d0 + '）'); st = endState(p); cur = { d: d0, b: group(st), c: [] }; }
  const close = () => { days.set(day, cur); changed.add(day); }, roll = to => { while (day < to) { close(); day = nextDay(day); cur = { d: day, b: group(st), c: [] }; } };
  for (const b of list.filter(x => x.t >= from).sort((x, y) => x.t - y.t || x.sent - y.sent || (x.name < y.name ? -1 : 1))) {
    roll(dayOf(b.t)); const diff = [];
    for (const [code, nm, ks] of b.areas) {
      const c = +code, old = st.get(c) || [], now = old.filter(k => typeOf(kinds[k][0]) !== b.type).concat(ks.map(kindNo)).sort((x, y) => x - y);
      if (ix.names[c] == null && ix.names[code] == null && nm) ix.names[c] = nm;
      if (now.join() !== old.join()) { diff.push([c, now]); if (now.length) st.set(c, now); else st.delete(c); }
    }
    if (diff.length) cur.c.push([minOf(b.t), group(diff)]);
  }
  roll(dayOf(until)); if (dayOf(until) === day) cur.u = Math.max(minOf(until), cur.c.length ? cur.c.at(-1)[0] : 0);   // u：その日の途中までしか記録がないとき、どこまでかを分で示す（日が終わると消える）
  close(); return changed;
}

/* ---- 地震（震度4以上） ---- */
const RK = ['1', '2', '3', '4', '5-', '5+', '6-', '6+', '7'], FULL = '震源・震度情報';
const minute = s => String(s || '').slice(0, 16);
/** 緯度・経度。震源要素の更新だけは「度分」（+4341.3 ＝ 43度41.3分）で書かれている */
const deg = s => { const v = +s, a = Math.abs(v); return Math.round((a >= 1000 || /^[+-]\d{4}/.test(s) ? Math.sign(v) * (Math.floor(a / 100) + a % 100 / 60) : v) * 10) / 10; };
/** 気象庁の地震一覧（list.json）から、1つの地震の記録を作る。市区町村ごとの震度がまだないときは null */
export function quakeOf(list, eid) {
  const mine = list.filter(e => e.eid === eid && e.ift !== '取消'), f = mine.filter(e => e.ttl === FULL && (e.int || []).length).sort((a, b) => a.ctt < b.ctt ? 1 : -1)[0]; if (!f) return null;
  const up = mine.filter(e => /震源要素更新/.test(e.ttl)).sort((a, b) => a.ctt < b.ctt ? 1 : -1)[0], src = up && up.cod ? up : f;
  const m = /^([+-][\d.]+)([+-][\d.]+)(?:([+-]\d+))?\//.exec(src.cod || ''), o = { id: eid, t: minute(src.at || f.at), n: src.anm || f.anm, m: String(src.mag || f.mag || ''), dp: m && m[3] != null ? Math.round(Math.abs(+m[3]) / 1000) : null, la: m ? deg(m[1]) : null, lo: m ? deg(m[2]) : null, x: String(f.maxi), i: {}, u: [], w: {} };
  const by = {}; for (const p of f.int) for (const c of p.city || []) { const v = String(c.maxi || ''), k = +c.code; if (!k) continue; if (RK.includes(v)) (by[v] = by[v] || []).push(k); else if (/5/.test(v)) o.u.push(k); }   // 「震度5弱以上とみられるが未入電」は u に
  for (const v of RK.slice().reverse()) if (by[v]) o.i[v] = by[v].sort((a, b) => a - b);
  o.u.sort((a, b) => a - b); return RK.includes(o.x) ? o : null;
}
/** 津波警報・注意報・予報（VTSE41）の本体 → { ids, areas：[[予報区, 1〜3]…] } */
export function parseTsunamiAreas(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml'); if (first(doc, 'Status') !== '通常' || first(doc, 'InfoType') === '取消') return { ids: [], areas: [] };
  const ids = first(doc, 'EventID').split(/\s+/).filter(Boolean), areas = [];
  for (const f of Array.from(doc.getElementsByTagName('Forecast'))) for (const it of kids(f, 'Item')) {
    const cat = kids(it, 'Category')[0], n = cat ? text(kids(cat, 'Kind')[0], 'Name') : '', lv = /解除/.test(n) ? 0 : /大津波警報/.test(n) ? 3 : /津波警報/.test(n) ? 2 : /津波注意報/.test(n) ? 1 : 0;
    if (lv) areas.push([text(kids(it, 'Area')[0], 'Name'), lv]);
  }
  return { ids, areas };
}
const quakeRow = v => [v.id, v.t, v.n, v.m, v.x, new Set([...Object.values(v.i).flat(), ...v.u]).size, Math.max(0, ...Object.keys(v.w || {}).map(Number))];

async function updateQuakes(io, store, meta, now, log) {
  const files = new Map(), list = await get(io, QUAKE_LIST, 'json'); if (!Array.isArray(list)) throw new Error('地震一覧の形式が違います');
  const ix = JSON.parse(await store.read('eq/index.json')), have = new Map(ix.q.map(r => [r[0], r])); meta.q = meta.q || {}; let n = 0;
  const ids = [...new Set(list.filter(e => RK.indexOf(String(e.maxi)) >= 3).map(e => e.eid))].sort();
  let tsu = null;
  for (const id of ids) {
    if (have.has(id) && !meta.q[id]) continue;   // 以前にまとめて作った分は、そのまま残す
    const v = quakeOf(list, id); if (!v) continue;
    const at = Date.parse(v.t + ':00+09:00'), recent = now - at < 2 * DAY, sig = list.filter(e => e.eid === id).map(e => e.ctt).sort().pop(); if (meta.q[id] && meta.q[id].s === sig && !recent) continue;
    const old = have.has(id) ? JSON.parse(await store.read('eq/' + id + '.json')) : null, w = new Map(); if (old && old.w) for (const [l, as] of Object.entries(old.w)) for (const a of as) w.set(a, +l);
    if (recent) {
      if (!tsu) { tsu = []; for (const e of entries(await get(io, FEED + 'eqvol.xml', 'text')).concat(entries(await get(io, FEED + 'eqvol_l.xml', 'text', 60000)))) if (/_VTSE41_/.test(e.url) && e.t > now - 3 * DAY && !tsu.some(x => x.url === e.url)) tsu.push(e); }
      for (const e of tsu) { if (e.t < at) continue; e.p = e.p || parseTsunamiAreas(await get(io, e.url, 'text')); if (e.p.ids.includes(id)) for (const [a, l] of e.p.areas) w.set(a, Math.max(l, w.get(a) || 0)); }
    }
    if (w.size) { for (const l of [3, 2, 1]) { const as = [...w].filter(x => x[1] === l).map(x => x[0]); if (as.length) v.w[l] = as; } }
    meta.q[id] = { s: sig }; const s = pack(v); if (old && pack(old) === s) continue;
    files.set('eq/' + id + '.json', s); have.set(id, quakeRow(v)); n++; log('地震：' + v.t + ' ' + v.n + ' 最大震度' + v.x);
  }
  const to = dayOf(now), out = { ...ix, to, q: [...have.values()].sort((a, b) => a[0] < b[0] ? -1 : 1) }, s = pack(out); if (s !== pack(ix)) files.set('eq/index.json', s);
  for (const id of Object.keys(meta.q)) if (!ids.includes(id)) delete meta.q[id];
  return { files, n };
}

/* ---- 1回分 ---- */
export function entries(xml) {
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(m => ({ url: (/<id>\s*([^<]+?)\s*<\/id>/.exec(m[1]) || [])[1] || '', t: Date.parse((/<updated>\s*([^<]+?)\s*<\/updated>/.exec(m[1]) || [])[1] || '') })).filter(e => e.url && Number.isFinite(e.t));
}
const README = (from, to, eqn) => `# ひなんウォッチ「過去の日時」用の記録

${from} から ${to} まで（日本時間）の、市区町村ごとの気象警報・注意報と土砂災害警戒情報の移り変わりです。1時間に1回、自動で足しています（\`src/kako.mjs\`）。

- 出典：気象庁。気象庁が発表した電文を加工して作成しました（2026-12-24 までは DMDATA.JP 経由で取得、2026-12-25 からは気象庁防災情報XML から取得）。気象庁の公式の記録ではありません。
- **過去の記録です。いま出ている警報ではありません。** 避難の判断には、気象庁や自治体の最新の発表を使ってください。
- \`eq/\`：2020-11-18 から震度4以上を観測した地震${eqn}件の、市区町村ごとの震度です。津波は、発表された最大の区分（1=注意報、2=警報、3=大津波警報）と予報区を付けています。
- 火山・洪水予報・緊急地震速報は含みません。訓練・試験の電文は除いています。
- 危険度の数字（1〜5）はひなんウォッチ独自の目安で、公式の警戒レベルそのものではありません。

\`index.json\`：警報の種類、市区町村名、日ごとの最大。\`YYYY-MM/YYYY-MM-DD.json\`：\`b\` は0時の状態、\`c\` は［0時からの分, 変わった市区町村の新しい状態］、\`u\` はその日の途中までしか記録がないとき、どこまでか（分）。
\`eq/index.json\`：［ID, 発生時刻, 震央, M, 最大震度, 震度のある市区町村の数, 津波の最大の区分］。\`eq/ID.json\`：\`i\` は震度ごとの市区町村コード、\`u\` は震度5弱以上とみられるが情報が届いていなかった市区町村、\`w\` は津波の区分ごとの予報区。
\`meta.json\`：どこまで足したか（自動処理用）。
`;

/** store：{ read(道) → 文字列か null、commit(Map（道 → 中身）, 説明) }。返すのは、したことのまとめ */
export async function run(io, store, { adir = null, log = console.log, force = false } = {}) {
  const now = io.now(), ix = JSON.parse(await store.read('index.json')), last = Object.keys(ix.days).sort().pop();
  const meta = JSON.parse(await store.read('meta.json') || 'null') || { at: 0, hw: startOf(last) + DAY - 1, t: startOf(last) + DAY - MIN, recent: {}, pend: {}, lost: [], more: true };
  if (!force && !meta.more && Math.floor(now / HOUR) === Math.floor(meta.at / HOUR)) return { due: false };
  const res = { due: true, read: 0, days: [], lost: [], left: 0, quakes: 0, rewound: false }, seen = new Set(Object.keys(meta.recent));

  // 1. まだ足していない電文を選ぶ（高頻度フィードで前回との間が抜けるときは、約7日分の長期フィードも読む）
  let rows = entries(await get(io, FEED + 'extra.xml', 'text')), long = false; const floor = meta.hw - LIMITS.slackMs;
  const more = async () => { if (!long) { long = true; rows = rows.concat(entries(await get(io, FEED + 'extra_l.xml', 'text', 60000))); } }, covers = t => rows.length && Math.min(...rows.map(e => e.t)) <= t;
  if (!covers(floor)) await more();
  if (!covers(meta.hw)) log('::warning::過去の記録：気象庁のフィードに残っていない時間があります（' + jst(meta.hw).slice(0, 16) + ' のあと）');
  const pick = t0 => { const m = new Map(); for (const e of rows) if (e.t >= t0 && e.url.startsWith(DATA) && NAME.test(fname(e.url))) m.set(fname(e.url), e); return [...m].map(([name, e]) => ({ name, ...e })).sort((a, b) => a.t - b.t || (a.name < b.name ? -1 : 1)); };
  const pend = meta.pend = meta.pend || {}, old = Object.entries(pend).map(([name, p]) => ({ name, url: DATA + name, t: p.t }));
  const want = old.concat(pick(floor).filter(e => !seen.has(e.name) && !pend[e.name] && !meta.lost.includes(e.name))).sort((a, b) => a.t - b.t || (a.name < b.name ? -1 : 1)), head = want.slice(0, LIMITS.perRun), got = new Map(), raw = new Map();

  let why = '';
  // 2. 本体を読む（古い順。読めなかったものは pend に残して先へ進み、次の実行で読めたら、その時刻に差し込む）
  const load = async (list, deadline, miss) => {
    let i = 0, stop = Infinity;
    await Promise.all(Array.from({ length: LIMITS.parallel }, async () => {
      while (i < list.length && i < stop) {
        const k = i++, e = list[k]; if (got.has(e.name)) continue; if (io.now() > deadline) { stop = Math.min(stop, k); return; }
        try { const xml = await get(io, e.url, 'text', 25000).catch(() => get(io, e.url, 'text', 25000)); got.set(e.name, parseBulletin(xml, e.name)); raw.set(e.name, xml); }
        catch (err) { if (miss) miss(e, err); }
      }
    }));
    return list.slice(0, Math.min(stop, list.length));
  };
  const deadline = now + LIMITS.budgetMs, tried = await load(head, deadline, (e, err) => {
    const n = (pend[e.name] ? pend[e.name].n : 0) + 1; pend[e.name] = { t: e.t, n };
    if (n >= LIMITS.tries) { delete pend[e.name]; meta.lost = meta.lost.concat(e.name).slice(-200); res.lost.push(e.name); why = err.message; }
  }), done = tried.filter(e => got.has(e.name)), fresh = done.map(e => got.get(e.name)).filter(Boolean);
  for (const e of done) delete pend[e.name];
  if (res.lost.length) log('::warning::過去の記録：' + LIMITS.tries + '回読めなかった電文' + res.lost.length + '通を飛ばします（' + res.lost.slice(0, 3).join('、') + (res.lost.length > 3 ? ' ほか' : '') + '：' + why + '）');
  res.read = done.length; res.left = want.length - tried.length; res.pend = Object.keys(pend).length;

  // 3. 足す。前回までに足した時刻より前（遅れて届いたもの）があれば、その時刻まで戻して足し直す
  const files = new Map(), complete = !res.left; let from = fresh.length ? Math.min(...fresh.map(b => b.t)) : null, list = fresh;
  if (from != null && from <= meta.t && meta.stuck >= LIMITS.tries) {   // 何度やっても戻せないときは、遅れて届いた分だけをあきらめて先へ進む（止まったままにしない）
    for (const b of fresh) if (b.t <= meta.t) { meta.lost = meta.lost.concat(b.name).slice(-200); res.lost.push(b.name); log('::warning::過去の記録：遅れて届いた電文を足せませんでした。飛ばします（' + b.name + '）'); }
    list = fresh.filter(b => b.t > meta.t); from = list.length ? Math.min(...list.map(b => b.t)) : null;
  }
  if (from != null && from <= meta.t) {
    if (!covers(from - MIN)) await more();
    const names = new Set(done.map(e => e.name)), again = pick(from - MIN).filter(e => e.t <= meta.hw && !names.has(e.name) && !pend[e.name] && !meta.lost.includes(e.name)); await load(again, deadline + 60000);
    if (again.some(e => !got.has(e.name))) {
      const m = { ...JSON.parse(await store.read('meta.json') || pack(meta)), stuck: (meta.stuck || 0) + 1, more: true }; await store.commit(new Map([['meta.json', pack(m)]]), '過去の記録（やり直し待ち）');
      log('::warning::過去の記録：遅れて届いた電文を足し直せませんでした。次の実行でやり直します'); return { ...res, stuck: m.stuck };
    }
    list = fresh.concat(again.map(e => got.get(e.name)).filter(Boolean)); res.rewound = true;
  }
  const until = complete ? now : Math.max(meta.t, ...fresh.map(b => b.t)), start = from != null && from <= meta.t ? from : meta.t + MIN;   // 時刻は分単位
  const need = [...new Set([dayOf(startOf(dayOf(start)) - HOUR), dayOf(start), last])].sort(), days = new Map();
  for (const d of need) { const s = await store.read(fileOf(d)); if (s) days.set(d, JSON.parse(s)); }
  for (const d of [...days.keys()]) if (d > dayOf(start)) days.delete(d);
  const names0 = pack([ix.kinds, ix.names]), changed = replay(days, list, ix, start, Math.max(until, start));
  let ixChanged = false;
  for (const d of [...changed].sort()) { files.set(fileOf(d), pack(days.get(d))); const s = summary(days.get(d), ix.kinds); if (pack(ix.days[d]) !== pack(s)) { ix.days[d] = s; ixChanged = true; } res.days.push(d); }
  if (ixChanged || names0 !== pack([ix.kinds, ix.names])) { ix.days = Object.fromEntries(Object.entries(ix.days).sort((a, b) => a[0] < b[0] ? -1 : 1)); files.set('index.json', pack(ix)); }

  // 4. 地震（読めなくても、警報の記録は進める）
  let eqn = null; try { const q = await updateQuakes(io, store, meta, now, log); for (const [p, s] of q.files) files.set(p, s); res.quakes = q.n; eqn = JSON.parse(files.get('eq/index.json') || await store.read('eq/index.json')).q.length; } catch (e) { log('::warning::過去の記録：地震一覧を足せませんでした（' + e.message + '）。次の実行でやり直します'); }

  // 5. どこまで足したかと一緒に、1つのコミットで残す
  if (tried.length) meta.hw = Math.max(meta.hw, tried.at(-1).t); if (complete) meta.hw = Math.max(meta.hw, ...pick(floor).map(e => e.t));
  meta.t = Math.max(meta.t, ...list.map(b => b.t)); meta.at = now; meta.more = !complete || !!res.pend; delete meta.stuck;
  const keep = {}, added = new Set(done.map(e => e.name)); for (const e of pick(meta.hw - LIMITS.keepNamesMs)) if (seen.has(e.name) || added.has(e.name)) keep[e.name] = e.t; for (const [k, t] of Object.entries(meta.recent)) if (t > meta.hw - LIMITS.keepNamesMs) keep[k] = t; meta.recent = keep;
  files.set('meta.json', pack(meta)); if (eqn != null && ixChanged) files.set('README.md', README(ix.from_ || '2020-11-27', Object.keys(ix.days).pop(), eqn));
  if (adir && raw.size) { try { await saveRaw(adir, now, raw); } catch (e) { log('::warning::過去の記録：電文の控えを作れませんでした（' + e.message + '）'); } }
  await store.commit(files, '過去の記録（自動）');
  return res;
}

/** 読んだ電文の本体を、まとめて圧縮する（似た電文が多いので、1通ずつより小さくなる） */
async function saveRaw(adir, now, raw) {
  const tmp = await mkdtemp(path.join(tmpdir(), 'kako-'));
  try {
    for (const [n, x] of raw) await writeFile(path.join(tmp, n), x);
    const d = path.join(adir, 'warn', dayOf(now)), out = path.resolve(d, jst(now).slice(11, 19).replace(/:/g, '') + '.tar.xz'); await mkdir(d, { recursive: true });
    await exec('tar', ['--sort=name', '--mtime=@0', '--owner=0', '--group=0', '--numeric-owner', '-cJf', out, '-C', tmp, '.'], { env: { ...process.env, XZ_OPT: '-6' }, maxBuffer: 1 << 26 });
    const mf = path.join(adir, '.month'); await stat(mf).catch(() => writeFile(mf, jst(now).slice(0, 7)));
  } finally { await rm(tmp, { recursive: true, force: true }); }
}

/* ---- kako ブランチの読み書き（取り出さずに、要るファイルだけを読み書きする） ---- */
export async function gitStore({ cwd = '.', branch = 'kako', remote = 'origin', create = false } = {}) {   // create：ブランチがなければ、空から作る
  const git = async (args, env) => (await exec('git', args, { cwd, env: { ...process.env, ...env }, maxBuffer: 1 << 28 })).stdout;
  const feed = (args, input) => new Promise((ok, no) => { const p = spawn('git', args, { cwd }); let o = '', e = ''; p.stdout.on('data', x => o += x); p.stderr.on('data', x => e += x); p.on('error', no); p.on('close', c => c ? no(new Error(e.trim() || 'git ' + args[0])) : ok(o.trim())); p.stdin.end(input); });
  const none = create && !(await git(['ls-remote', '--heads', remote, 'refs/heads/' + branch])).trim();
  if (!none) await git(['fetch', '--quiet', '--depth=1', '--filter=blob:none', remote, branch]); const parent = none ? null : (await git(['rev-parse', 'FETCH_HEAD'])).trim();
  return {
    parent,
    async read(p) { return parent && (await git(['ls-tree', parent, '--', p])).trim() ? git(['show', parent + ':' + p]) : null; },
    async commit(files, msg) {
      const dir = await mkdtemp(path.join(tmpdir(), 'kako-ix-')), env = { GIT_INDEX_FILE: path.join(dir, 'index') };
      try {
        await git(['read-tree', parent || '--empty'], env);
        for (const [p, s] of files) await git(['update-index', '--add', '--cacheinfo', '100644,' + await feed(['hash-object', '-w', '--stdin'], s) + ',' + p], env);
        const tree = (await git(['write-tree', '--missing-ok'], env)).trim();
        const c = (await git(['-c', 'user.name=hinan-watch-bot', '-c', 'user.email=hinan-watch-bot@users.noreply.github.com', 'commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', msg])).trim();
        await git(['push', '--quiet', remote, c + ':refs/heads/' + branch]); return c;   // ほかから先に書かれていたら失敗し、次の実行でやり直す
      } finally { await rm(dir, { recursive: true, force: true }); }
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const r = await run({ now: () => Date.now(), fetch }, await gitStore(), { adir: process.env.ARCHIVE_DIR || 'archive-new', force: process.argv.includes('--force') });
    console.log(r.due ? `過去の記録：電文${r.read}通を足した（残り${r.left}通${r.pend ? '、読み直し待ち' + r.pend + '通' : ''}） ${r.days.join(' ')}${r.quakes ? ' 地震' + r.quakes + '件' : ''}${r.rewound ? ' （遅れて届いた分を足し直した）' : ''}` : '過去の記録：この時間の分は足してあります');
  } catch (e) { console.log('::warning::過去の記録を足せませんでした（' + e.message + '）。次の実行でやり直します'); process.exitCode = 1; }
}
