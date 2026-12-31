// 世界各国の公式の警報（WMO 荒天情報センター SWIC がまとめたもの）を、国×現象に整理して data/world.json に書く。サイトと、Bluesky の海外の投稿（src/overseas.mjs）が使う。
//
// 使ってよい根拠（2026-12-27 に確認。https://severeweather.wmo.int/note.html）
//   「The information is free for re-use by media or other websites.」条件：各国の気象機関などが発表したものだと示すこと。
//   robots.txt は /json/ を禁じていない（/v2/ などは禁止なので使わない）。
// r と u（州・県ごとの色分け用）：r は、地域名から分かった州・県と、そこで最大の深刻度。u は、州・県を特定できない地域を含む警報の、最大の深刻度（無ければ0）。サイトは u の分だけ国全体を塗る。
// ブラジルと南アフリカは、まとめに警報が入っていないため、各機関の配信から直接読んで足す（src/direct.mjs）。
//   カナダ：環境・気候変動省の利用許諾（v2.1）が、警報は内容と意図を変えずに載せるよう求めているため、まとめずに1件ずつ原文のまま載せる。
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from './adm1.mjs';
import { direct, COVER } from './direct.mjs';

const BASE = 'https://severeweather.wmo.int/json/'; export const ALL = BASE + 'wmo_all.json', SOURCES = BASE + 'sources.json';
const UA = 'hinan-watch-bot (+https://saigai.hinan.org/)', EVERY = 9 * 60000, DAY = 864e5;
const DIRECT = new Set(['US', 'KR', 'TW', 'JP']);   // 別の公式の配信から直接読んでいる国・地域
/** 配信元の名前（de-dwd-en）から国・地域のコード */
export const cc = src => src === 'uk-bviddm-en' ? 'VG' : src.startsWith('uk-') ? 'GB' : src.slice(0, 2).toUpperCase();
// 現象の見分け：英・西・葡・仏・独・伊・尼・アラビア語など。上から順に見る
const HZ = [['tsunami', /tsunami|海啸/i], ['volcano', /volcan|ash ?fall/i], ['eq', /earthquake|sismo|gempa/i], ['tornado', /tornado|waterspout|trombe/i], ['typhoon', /tropical|cyclon|cicl[oó]n|hurricane|hurac|typhoon|台风/i], ['snowslide', /avalanch|lavin|aludes/i], ['slide', /landslide|desliz|debris|mudslide|geological|longsor|glissement/i], ['flash', /flash ?flood/i],
  ['surge', /coastal ?(event|flood)|storm ?surge|high tide|marea alta|costeros|submersion|storm tide/i], ['flood', /flood|inundac|inunda[cç]|crue|banjir|riverine|hochwasser/i], ['fire', /fire|incendi|feu/i], ['storm', /thunder|lightning|torment|tempestade|orage|gewitter|petir|hail|granizo|squall|convective|عواصف|رعد/i], ['snow', /snow|blizzard|\bice\b|icing|icy|freezing rain|winter|nieve|nevad|neige|schnee|slippery|glaze|verglas/i],
  ['cold', /cold|frost|low.?temp|freez|m[ií]nim|frente fr|helada|friagem|froid|k[aä]lte|باردة/i], ['heat', /heat|high.?temp|hot|calor|altas temp|m[aá]xim|canicule|chaleur|hitze|حر/i], ['rain', /rain|lluvi|precipita|chuva|pluie|pioggia|regen|hujan|mưa|أمطار|امطار/i], ['fog', /fog|mist|niebla|nevoeiro|brouillard|nebbia|nebel|haze|dust|sand|polvo|calima|visib|ضباب|غبار/i], ['wave', /wave|swell|surf|high seas|oleaj|olas|mar grossa|houle|ondas/i],
  ['wind', /wind|gale|gust|vient|vento|vent\b|storm-force|monsoon|sturm|ventos|رياح/i], ['dry', /drought|\bdry|sequ[ií]a|seca|umidade|humidity/i], ['air', /air quality|smog|pollution/i], ['evac', /evacuat|civil/i]];
export const hazard = (ev, head) => { for (const s of [ev, head]) for (const [k, re] of HZ) if (re.test(s || '')) return k; return 'other'; };
const utc = s => s ? Date.parse(String(s).replace(' ', 'T') + 'Z') || 0 : 0, clean = s => String(s || '').replace(/\s+/g, ' ').trim();

/** 州・県への結び付けで思わぬ失敗があっても、中継は止めない（国全体の色のままになる） */
const where = (c, a, id) => { try { return resolve(c, a, id); } catch (e) { return { c: [], rest: true }; } };
export function build(all, now) {
  if (!all || !Array.isArray(all.items) || !utc(all.lastUpdated)) throw new Error('形が変わりました');
  const g = new Map(), out = []; let bad = 0;
  for (const i of all.items) {
    const src = String(i.capURL || i.url || '').split('/')[0]; if (!/^[a-z]{2}-/.test(src)) { bad++; continue; }
    const c = cc(src); if (DIRECT.has(c)) continue;
    const sent = utc(i.sent), end = utc(i.expires), eff = utc(i.effective); if (end ? end <= now : now - sent > DAY) continue;   // 期限の記載がないものは、発表から24時間まで
    if (/\b(test|exercise|cancel(led|ation)?)\b/i.test(i.event + ' ' + i.headline)) continue;
    const s = Math.max(1, Math.min(4, +i.s || 1)), ev = clean(i.event), head = clean(i.headline), area = clean(i.areaDesc), h = hazard(ev, head), q = where(c, area, i.id);
    const mark = o => { for (const k of q.c) o.r[k] = Math.max(o.r[k] || 0, s); if (q.rest) o.u = Math.max(o.u, s); return o; };
    if (c === 'CA') { out.push(mark({ id: 'CA:' + i.id, c, h, s, n: 1, ev: [head ? ev + ' — ' + head : ev], a: area, t: sent, e: end, src, r: {}, u: 0 })); continue; }
    const k = c + ':' + h, o = g.get(k) || { id: k, c, h, s: 0, n: 0, ev: [], a: [], t: 0, e: 0, src, r: {}, u: 0 }; g.set(k, o); mark(o);
    o.n++; o.t = Math.max(o.t, Math.min(sent || eff, now)); o.e = Math.max(o.e, end); if (s > o.s) { o.s = s; o.a = []; o.ev = []; }   // 地域と原文は、いちばん重いものを優先
    if (s === o.s) { if (o.ev.length < 3 && !o.ev.includes(ev)) o.ev.push(ev.slice(0, 90)); if (o.a.length < 6 && area && !o.a.includes(area.slice(0, 70))) o.a.push(area.slice(0, 70)); }
  }
  if (all.items.length && bad > all.items.length / 2) throw new Error('配信元の名前が読めません');
  for (const o of g.values()) out.push({ ...o, a: o.a.join(' / ') });
  return { upd: utc(all.lastUpdated), items: out };
}
export function cover(j) {   // この配信に入っている国・地域と、発表機関の名前・位置（「対応していない」と「出ていない」を分けるため）
  const m = {}; for (const x of j.sources) { const s = x.source, c = cc(s.sourceId); if (DIRECT.has(c)) continue; const nm = clean((s.byLanguage[0] || {}).name).replace(/^[^:]*:\s*/, ''), ll = String(s.latlng || '').split(',').map(Number); if (m[c]) { if (!m[c][0].includes(nm)) m[c][0] += ' / ' + nm; } else m[c] = [nm, +(+ll[0]).toFixed(1) || 0, +(+ll[1]).toFixed(1) || 0]; }
  if (Object.keys(m).length < 50) throw new Error('発表機関の一覧が少なすぎます'); return m;
}
/** 直接読んだ国を足す。読めたときは、まとめの分と入れ替える。長く読めないときは、まとめにも無ければ「対応なし」にする（「警報なし」と取り違えないため） */
export function join(o, d) {
  const cover = { ...o.cover }; let items = o.items;
  for (const [c, v] of Object.entries(d)) { if (v.ok) { items = items.filter(i => i.c !== c).concat(v.items); cover[c] = COVER[c]; } else if (!items.some(i => i.c === c)) delete cover[c]; }
  return { ...o, items, cover };
}
export async function run({ dir = 'data', fetch: f = fetch, now = Date.now(), log = console.log } = {}) {
  const file = path.join(dir, 'world.json'); let p = {}; try { p = JSON.parse(await readFile(file, 'utf8')); } catch (e) {}
  if (p.at && now - p.at < EVERY) { log('世界：前回から間がないので読みません'); return p; }   // 相手の負担を減らすため、約10分に1回
  const get = async u => { const r = await f(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(40000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  let o = { v: 1, at: p.at || 0, upd: p.upd || 0, items: p.items || [], cover: p.cover || {}, cat: p.cat || 0 };
  try { if (now - o.cat > DAY || !Object.keys(o.cover).length) { o.cover = cover(await get(SOURCES)); o.cat = now; } } catch (e) { log('発表機関の一覧：' + e.message); }
  try { o = { ...o, ...build(await get(ALL), now), at: now }; o = join(o, await direct({ dir, fetch: f, now, log, hazard })); log('世界：' + new Set(o.items.map(i => i.c)).size + 'か国・地域 ' + o.items.length + '件'); } catch (e) { o.err = String(e.message).slice(0, 160); log('世界：読めませんでした（' + o.err + '）'); }
  await writeFile(file, JSON.stringify(o)); return o;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run().catch(e => { console.error(e); process.exitCode = 1; });
