// 台湾・韓国の公式の警報を読み、サイト（saigai.hinan.org）が使える形にして data/asia.json に書く。
// どちらの配信も、ほかのサイトのページから直接は読めない（CORS の許可がない）ため、ここで中継する。Bluesky の海外の投稿（src/overseas.mjs）も使う。
//
// 使ってよいことを確かめた配信だけを読む（2026-12-27 に確認）
//   韓国：気象庁（KMA）の CAP 配信。配信の中の copyright 欄が「public domain」。
//   台湾：国家災害防救科技中心（NCDR）「民生示警公開資料平台」。使用規範で、複製・加工・サービスでの提供を認めている。
//         条件：版権を主張しない、公式を装わない、発表時刻と有効期限に注意し、できるだけ早く更新する。
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { DOMParser } from '@xmldom/xmldom';

export const KMA = 'https://www.weather.go.kr/w/rss/cap/warning.do';
export const NCDR = 'https://alerts.ncdr.nat.gov.tw/JSONAtomFeeds.ashx';
const UA = 'hinan-watch-bot (+https://saigai.hinan.org/)';

const xml = s => new DOMParser({ onError() {} }).parseFromString(String(s).replace(/^\uFEFF/, ''), 'text/xml');
const els = (n, tag) => Array.from(n.getElementsByTagName(tag));
const text = (n, tag) => { const e = els(n, tag)[0]; return e ? String(e.textContent || '').trim() : ''; };
const params = d => Object.fromEntries(els(d, 'parameter').map(p => [text(p, 'valueName'), text(p, 'value')]));

/* ---- 韓国 ---- */
const KR = [[/^Seoul/, 'KR-11'], [/^Busan/, 'KR-26'], [/^Daegu/, 'KR-27'], [/^Incheon|^Five West Sea Islands/, 'KR-28'], [/^Gwangju/, 'KR-29'], [/^Daejeon/, 'KR-30'], [/^Ulsan/, 'KR-31'], [/^Sejong/, 'KR-50'], [/^Gyeonggi/, 'KR-41'], [/^Gangwon/, 'KR-42'],
  [/^Chungcheongbuk/, 'KR-43'], [/^Chungcheongnam/, 'KR-44'], [/^Jeonbuk|^Jeollabuk/, 'KR-45'], [/^Jeonnam|^Jeollanam/, 'KR-46'], [/^Gyeongsangbuk|^Ulleungdo/, 'KR-47'], [/^Gyeongsangnam/, 'KR-48'], [/^Jeju/, 'KR-49']];
/** かっこの外のコンマで区切る */
export function splitTop(s) { const out = []; let d = 0, cur = ''; for (const c of s) { if (c === '(') d++; if (c === ')') d--; if (c === ',' && d <= 0) { out.push(cur.trim()); cur = ''; } else cur += c; } if (cur.trim()) out.push(cur.trim()); return out; }
export function krArea(a) {
  const hit = KR.find(k => k[0].test(a)); if (!hit) return [];
  if (/^Jeonnam-Gwangju/.test(a)) {   // 2026年に統合された全南・光州。地図の境界は統合前なので、内容から塗る範囲を決める
    const inner = (a.match(/\((.*)\)\s*$/) || [])[1];
    if (inner == null) return ['KR-46', 'KR-29'];
    if (/^except/.test(inner)) return /Gwangju/.test(inner) ? ['KR-46'] : ['KR-46', 'KR-29'];
    return /Gwangju/.test(inner) ? (/,/.test(inner) ? ['KR-46', 'KR-29'] : ['KR-29']) : ['KR-46'];
  }
  return [hit[1]];
}
/** 電文の t6（その時刻に出ている特報の全部の一覧）を読む。読めない形なら例外 */
export function parseKr(capXml) {
  const d = xml(capXml), p = params(d), t6 = p.t6;
  if (t6 == null) throw new Error('韓国：発表中の一覧（t6）がありません');
  const items = [];
  for (const line of t6.split('\n').map(x => x.trim()).filter(Boolean)) {
    const m = line.match(/^o\s*(.+?)\s*:\s*(.+)$/); if (!m) { if (/none|없음/i.test(line)) continue; throw new Error('韓国：一覧の形が変わりました：' + line.slice(0, 60)); }
    const areas = splitTop(m[2]), land = areas.filter(a => krArea(a).length), pc = [...new Set(land.flatMap(krArea))];
    if (!pc.length) continue;   // 海域だけの特報は載せない
    const w = m[1].replace(/([a-z])([A-Z])/g, '$1 $2').trim();
    items.push({ ev: w, areas: pc, text: land.join(', ') });
  }
  return { issued: Date.parse(text(d, 'sent')), items };
}
async function krNow(get, prev) {
  const feed = xml(await get(KMA)), its = els(feed, 'item').map(i => ({ link: text(i, 'link'), at: Date.parse(text(i, 'pubDate')) })).filter(i => /^https:\/\/www\.weather\.go\.kr\//.test(i.link)).sort((a, b) => b.at - a.at);
  if (!its.length) throw new Error('韓国：配信が空です');
  let r = null, err = null;
  for (const i of its.filter(x => x.at === its[0].at).slice(0, 3)) { try { r = parseKr(await get(i.link)); break; } catch (e) { err = e; } }
  if (!r) throw err;
  const old = new Map(((prev && prev.items) || []).map(i => [i.ev + '|' + i.areas.join(), i.since]));   // 続いている特報は、初めて見た時刻を引き継ぐ
  for (const i of r.items) i.since = old.get(i.ev + '|' + i.areas.join()) || r.issued;
  return r;
}

/* ---- 台湾 ---- */
const TW = { 63: 'TPE', 65: 'TPQ', 68: 'TAO', 66: 'TXG', 67: 'TNN', 64: 'KHH', 10002: 'ILA', 10004: 'HSQ', 10005: 'MIA', 10007: 'CHA', 10008: 'NAN', 10009: 'YUN', 10010: 'CYQ', 10013: 'PIF', 10014: 'TTT', 10015: 'HUA', 10016: 'PEN', 10017: 'KEE', 10018: 'HSZ', 10020: 'CYI', '09020': 'KIN', '09007': 'LIE' };
const TWN = { 臺北市: 'TPE', 新北市: 'TPQ', 桃園市: 'TAO', 臺中市: 'TXG', 臺南市: 'TNN', 高雄市: 'KHH', 宜蘭縣: 'ILA', 新竹縣: 'HSQ', 苗栗縣: 'MIA', 彰化縣: 'CHA', 南投縣: 'NAN', 雲林縣: 'YUN', 嘉義縣: 'CYQ', 屏東縣: 'PIF', 臺東縣: 'TTT', 花蓮縣: 'HUA', 澎湖縣: 'PEN', 基隆市: 'KEE', 新竹市: 'HSZ', 嘉義市: 'CYI', 金門縣: 'KIN', 連江縣: 'LIE' };
export function twCode(v) { v = String(v).trim(); if (/^6[3-8]/.test(v)) return 'TW-' + TW[v.slice(0, 2)]; const k = TW[v.slice(0, 5)]; return k ? 'TW-' + k : null; }
export const twNames = s => { s = String(s).replace(/台/g, '臺'); return Object.keys(TWN).filter(n => s.includes(n)).map(n => 'TW-' + TWN[n]); };
// 災害に関わる種類だけ（停電・断水・鉄道の遅れなどは載せない）
export const TW_KEEP = /地震|海嘯|颱風|雨|雷|土石流|崩塌|淹水|河川|水位|水庫|洩洪|放流|低溫|高溫|強風|濃霧|浪|空氣|道路封閉|停班|停課|火山|核子|林火|疏散|避難/;
export function parseTwCap(capXml) {
  const d = xml(capXml), p = params(d), areas = new Set(); let lat = null, lon = null;
  for (const a of els(d, 'area')) {
    for (const g of els(a, 'geocode')) { const c = twCode(text(g, 'value')); if (c) areas.add(c); }
    for (const c of twNames(text(a, 'areaDesc'))) areas.add(c);
    const m = text(a, 'circle').match(/^(-?[\d.]+)\s*,\s*(-?[\d.]+)/); if (m && lat == null) { lat = +m[1]; lon = +m[2]; }
  }
  const desc = text(d, 'description');
  if (!areas.size) for (const c of twNames(desc)) areas.add(c);
  return { head: text(d, 'headline'), text: desc.replace(/\s+/g, ' ').slice(0, 400), sev: text(d, 'severity'), color: [p.alert_color, p.severity_level].filter(Boolean).join(' '), org: text(d, 'senderName'), sent: Date.parse(text(d, 'sent')), exp: Date.parse(text(d, 'expires')) || null, areas: [...areas].sort(), lat, lon };
}
async function twNow(get, prev, now) {
  const j = JSON.parse((await get(NCDR)).replace(/^\uFEFF/, '')); if (!j || !/NCDR/.test(j.title || '')) throw new Error('台湾：配信の形が変わりました');
  const known = new Map(((prev && prev.items) || []).map(i => [i.id, i])), items = [], todo = [];
  for (const e of [].concat(j.entry || [])) {
    const ev = (e.category && e.category['@term']) || e.title || ''; if (e.status !== 'Actual' || e.msgType === 'Cancel' || !TW_KEEP.test(ev)) continue;
    const link = e.link && (e.link['@href'] || e.link); if (!/^https:\/\/alerts\.ncdr\.nat\.gov\.tw\//.test(link || '')) continue;
    if (known.has(e.id)) items.push(known.get(e.id)); else todo.push({ id: e.id, ev, link, sum: (e.summary && e.summary['#text']) || '', sent: Date.parse(e.updated) });
  }
  let miss = 0;
  for (let n = 0; n < Math.min(todo.length, 90); n += 6) await Promise.all(todo.slice(n, n + 6).map(async e => {
    try { items.push({ id: e.id, ev: e.ev, url: e.link, ...parseTwCap(await get(e.link)) }); }
    catch (x) { miss++; items.push({ id: e.id, ev: e.ev, url: e.link, head: e.ev, text: e.sum.slice(0, 400), sev: '', color: '', org: '', sent: e.sent, exp: null, areas: twNames(e.sum), lat: null, lon: null, part: true }); }
  }));
  for (const e of todo.slice(90)) items.push({ id: e.id, ev: e.ev, url: e.link, head: e.ev, text: e.sum.slice(0, 400), sev: '', color: '', org: '', sent: e.sent, exp: null, areas: twNames(e.sum), lat: null, lon: null, part: true });
  return { issued: Date.parse(j.updated), miss, items: items.filter(i => !i.exp || i.exp > now).map(({ part, ...i }) => i) };
}

export async function run({ dir = 'data', fetch: f = fetch, now = Date.now(), log = console.log } = {}) {
  const file = path.join(dir, 'asia.json'); let prev = {}; try { prev = JSON.parse(await readFile(file, 'utf8')); } catch (e) {}
  const get = async u => { const r = await f(u, { headers: { 'user-agent': UA, 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + u.slice(0, 80)); return r.text(); };
  const out = { v: 1 };
  for (const [k, fn] of [['kr', krNow], ['tw', twNow]]) {   // 片方が読めなくても、もう片方は更新する。読めなかった側は前の内容と時刻を残す（サイトが古さを見て隠す）
    try { out[k] = { at: now, ...(await fn(get, prev[k], now)) }; log(k + '：' + out[k].items.length + '件'); }
    catch (e) { out[k] = prev[k] ? { ...prev[k], err: String(e.message || e).slice(0, 160) } : { at: 0, items: [], err: String(e.message || e).slice(0, 160) }; log(k + '：読めませんでした（' + out[k].err + '）'); }
  }
  await writeFile(file, JSON.stringify(out)); return out;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run().catch(e => { console.error(e); process.exitCode = 1; });
