// 米国の公式の警報（国立気象局 NWS）と火山の警戒（地質調査所 USGS）を読み、州×種類にまとめて data/us.json に書く。
// サイトは米国の「いま」を NWS から直接読むので、これは過去の記録（src/kako-world.mjs）のためだけに使う。まとめ方と危険度の決め方は、サイト本体と同じ。
// 使ってよい根拠：どちらも公有（パブリックドメイン）。条件：自分のものだと主張しない、公式や提携・推奨を装わない、手を加えたものを公式の資料として出さない（https://www.weather.gov/disclaimer ）。
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { REGION } from './overseas-names.mjs';

export const NWS = 'https://api.weather.gov/alerts/active?status=actual&message_type=alert,update', HANS = 'https://volcanoes.usgs.gov/hans-public/api/volcano/getElevatedVolcanoes';
const UA = 'hinan-watch-bot (+https://saigai.hinan.org/)', EVERY = 9 * 60000;
/** 危険度の目安（サイトの usSev と同じ） */
export function sev(p) {
  const e = p.event, x = p.parameters || {}; if (/CATASTROPHIC/i.test([].concat(x.tornadoDamageThreat || [], x.flashFloodDamageThreat || []).join())) return 5;
  if (/^(Tsunami|Hurricane|Typhoon|Storm Surge|Extreme Wind|Tornado) Warning|Evacuation|Nuclear|Radiolog/.test(e) || (/Warning|Emergency/.test(e) && p.severity === 'Extreme')) return 4;
  return /Warning|Emergency/.test(e) || /^(Hurricane|Typhoon|Tsunami|Storm Surge) Watch/.test(e) ? 3 : /Watch|Advisory/.test(e) ? 2 : 1;
}
/** 州×種類にまとめる。海域だけのものは含めない。a は地域の名前（8つまで。残りは数だけ） */
export function group(j, now) {
  if (!j || !Array.isArray(j.features)) throw new Error('形が変わりました'); const g = new Map();
  for (const f of j.features) {
    const p = f.properties || {}; if (p.status !== 'Actual' || !p.event || /^Test/.test(p.event) || p.messageType === 'Cancel') continue; const end = Date.parse(p.ends || p.expires) || 0; if (end && end <= now) continue;
    for (const st of new Set(((p.geocode || {}).UGC || []).map(u => 'US-' + u.slice(0, 2)))) {
      if (!REGION[st]) continue; const k = st + '|' + p.event, o = g.get(k) || { st, ev: p.event, n: 0, s: 0, t: 0, e: 0, a: [] }; g.set(k, o); const ab = st.slice(3);
      o.n++; o.s = Math.max(o.s, sev(p)); o.t = Math.max(o.t, Date.parse(p.sent) || 0); o.e = Math.max(o.e, end);
      for (const a of String(p.areaDesc || '').split(';').map(s => s.trim())) if (a && (!/, [A-Z]{2}$/.test(a) || a.endsWith(', ' + ab)) && !o.a.includes(a)) o.a.push(a);
    }
  }
  return [...g.values()].map(o => ({ ...o, a: o.a.slice(0, 8).join(' / ') + (o.a.length > 8 ? ' … (+' + (o.a.length - 8) + ')' : '') }));
}
export function volcanoes(a) { if (!Array.isArray(a)) throw new Error('火山：形が変わりました'); return a.map(v => ({ vnum: String(v.vnum), volcano_name: v.volcano_name, alert_level: v.alert_level, color_code: v.color_code, sent_unixtime: v.sent_unixtime, obs_abbr: v.obs_abbr, obs_fullname: v.obs_fullname })); }

export async function run({ dir = 'data', fetch: f = fetch, now = Date.now(), log = console.log } = {}) {
  const file = path.join(dir, 'us.json'); let p = {}; try { p = JSON.parse(await readFile(file, 'utf8')); } catch (e) {}
  if (p.at && now - p.at < EVERY) { log('米国：前回から間がないので読みません'); return p; }
  const get = async u => { const r = await f(u, { headers: { 'user-agent': UA, accept: 'application/geo+json, application/json' }, signal: AbortSignal.timeout(40000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  let o = { v: 1, at: p.at || 0, items: p.items || [], volc: p.volc || [] };
  try { const items = group(await get(NWS), now); o = { ...o, at: now, items }; log('米国：' + items.length + '件'); } catch (e) { o.err = String((e && e.message) || e).slice(0, 160); log('米国：読めませんでした（' + o.err + '）'); }
  try { o.volc = volcanoes(await get(HANS)); } catch (e) { log('米国の火山：読めませんでした（' + String((e && e.message) || e).slice(0, 160) + '）'); }   // 火山が読めないときは、前の内容のまま
  await writeFile(file, JSON.stringify(o)); return o;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run().catch(e => { console.error(e); process.exitCode = 1; });
