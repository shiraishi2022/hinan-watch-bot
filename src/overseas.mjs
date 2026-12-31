// 海外の警報級（危険度3）以上を投稿するための、読み取りと判断。危険度の決め方はサイト本体（海外の警報）と同じ。
//
// 使うのは、再利用が認められていることを確かめた配信だけ
//   米国 NWS・USGS（公有）／韓国 KMA（配信に public domain の表示）／台湾 NCDR（使用規範で許可）／世界各国 WMO SWIC（発表機関を示せば自由に再利用できる）
//   カナダ：警報の内容と意図を変えないことが条件なので、発表の名前を原文のまま書く。
//
// 投稿の仕方（数が多いため）
//   危険度4以上・地震・津波 … 見つけしだい、国ごとに1件
//   危険度3               … 30分に1回、世界の分を1件にまとめる
//   続いている警報は、出たときと強まったときだけ。3時間以上消えていて、また出たら、あらためて投稿する。
import path from 'node:path';
import { Core } from './site-core.mjs';
import { get } from './jma.mjs';
import { readJson } from './state.mjs';
import { REGION, HAZARD, USH, KRH, TWH } from './overseas-names.mjs';

const MIN = 60000, HOUR = 3600000;
export const NWS = 'https://api.weather.gov/alerts/active?status=actual', HANS = 'https://volcanoes.usgs.gov/hans-public/api/volcano/getElevatedVolcanoes', USGS = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson';
export const OV = { staleMin: 45, digestMin: 30, endHours: 3, quakeHours: 6, maxPerRun: 3, maxPerDay: 60 };
const DN = new Intl.DisplayNames(['en'], { type: 'region' }), NAME = { HK: 'Hong Kong', MO: 'Macao', PS: 'Palestine', CD: 'DR Congo', CG: 'Republic of the Congo', CI: 'Ivory Coast', CZ: 'Czech Republic', TR: 'Turkey', MM: 'Myanmar' };
export const country = c => NAME[c] || DN.of(c) || c;
/** 国旗の絵文字（国・地域のコード2文字から作る） */
export const flag = c => (/^[A-Z]{2}$/.test(c || '') ? String.fromCodePoint(...[...c].map(x => 0x1F1E6 + x.charCodeAt(0) - 65)) : '');
const BY = new Map(); for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) { const c = String.fromCharCode(a, b); try { const n = country(c); if (n && n !== c && !/^Unknown/.test(n) && !BY.has(n)) BY.set(n, c); } catch (e) {} }
/** 地震の場所の最後の地名から国を決める（「…, Fiji」）。はっきりしないときは空にして、国旗を付けない */
export const placeCountry = p => { const n = String(p).split(',').pop().trim(); return p.includes(',') ? Object.entries(REGION).some(([k, v]) => k.startsWith('US-') && v === n && n !== 'Georgia') || n === 'CA' ? 'US' : n === 'Georgia' ? '' : BY.get(n) || '' : ''; };
const pick = (s, rows) => { for (const [re, k] of rows) if (re.test(s)) return k; return 'other'; };
// 画像のフォントで確実に出せる文字（ラテン文字）だけの地名を使う。ほかの文字の地名は書かない
const latin = s => /^[\p{Script=Latin}\p{M}\p{N}\p{P}\s°+]+$/u.test(s) && /\p{L}/u.test(s);
const tidy = a => [...new Set(a.map(s => { s = s.replace(/\s+/g, ' ').replace(/\s*:\s*(The entire)?\s*$/i, ''); if (s.split('(').length > s.split(')').length) s = s.slice(0, s.lastIndexOf('(')); return s.replace(/[\s,;.]+$/, '').trim(); }).filter(s => s && latin(s)))];

/* 米国 */
export function usSev(p) {
  const e = p.event, x = p.parameters || {}; if (/CATASTROPHIC/i.test([].concat(x.tornadoDamageThreat || [], x.flashFloodDamageThreat || []).join())) return 5;
  if (/^(Tsunami|Hurricane|Typhoon|Storm Surge|Extreme Wind|Tornado) Warning|Evacuation|Nuclear|Radiolog/.test(e) || (/Warning|Emergency/.test(e) && p.severity === 'Extreme')) return 4;
  return /Warning|Emergency/.test(e) || /^(Hurricane|Typhoon|Tsunami|Storm Surge) Watch/.test(e) ? 3 : 1;
}
export function parseUs(j, now) {
  if (!j || !Array.isArray(j.features)) throw new Error('米国：形が変わりました'); const g = new Map();
  for (const f of j.features) {
    const p = f.properties || {}; if (p.status !== 'Actual' || !p.event || /^Test/.test(p.event) || p.messageType === 'Cancel') continue;
    const end = Date.parse(p.ends || p.expires) || 0; if (end && end <= now) continue; const sev = usSev(p); if (sev < 3) continue;
    for (const st of new Set(((p.geocode || {}).UGC || []).map(u => 'US-' + u.slice(0, 2)))) {   // 海域だけのものは含めない
      if (!REGION[st]) continue; const k = 'US|' + st + '|' + p.event, o = g.get(k) || { key: k, src: 'nws', c: 'US', h: pick(p.event, USH), label: p.event, sev: 0, time: 0, areas: [REGION[st]], org: 'US National Weather Service' }; g.set(k, o);
      o.sev = Math.max(o.sev, sev); o.time = Math.max(o.time, Date.parse(p.sent) || 0);
    }
  }
  return [...g.values()];
}
export function parseHans(a) {
  if (!Array.isArray(a)) throw new Error('米国の火山：形が変わりました');
  return a.map(v => ({ key: 'US|volcano|' + v.vnum, src: 'hans', c: 'US', h: 'volcano', label: v.volcano_name + ' volcano ' + v.alert_level + ' (aviation code ' + v.color_code + ')', sev: { WARNING: 4, WATCH: 3 }[v.alert_level] || 1, time: v.sent_unixtime * 1000, areas: [], org: 'US Geological Survey' }));
}
export function parseUsgs(j, now) {
  if (!j || !Array.isArray(j.features)) throw new Error('世界の地震：形が変わりました');
  const by = new Map(j.features.map(f => ['usgs:' + f.id, f.properties || {}]));
  return Core.parseUsgs(j).filter(q => now - q.time < OV.quakeHours * HOUR).map(q => { const p = by.get(q.id), place = String(p.place || '').trim(); return { key: q.id, src: 'usgs', c: '', h: 'eq', now: true, label: 'Magnitude ' + (+p.mag).toFixed(1) + ' earthquake', place, sev: q.sev, time: q.time, areas: [place], tsunami: !!p.tsunami, depth: ((q.parts[0] || [])[1]), ...(q.lat != null ? { ll: [q.lat, q.lon] } : {}), org: 'US Geological Survey' }; });
}
/* 韓国・台湾（data/asia.json） */
export const parseKr = b => b.items.map(i => ({ key: 'KR|' + i.ev, src: 'kma', c: 'KR', h: pick(i.ev, KRH), label: i.ev, sev: /Critical|Severe|Grave|Extreme/i.test(i.ev) ? 4 : /Warning/i.test(i.ev) ? 3 : 2, time: i.since || b.issued, areas: i.areas.map(a => REGION[a]).filter(Boolean), org: 'Korea Meteorological Administration' }));
export function twSev(i, h) {
  const s = [i.ev, i.head, i.color].join(' ');
  if (h === 'road' || h === 'off') return 1; if (h === 'dam' || h === 'fog' || h === 'air') return 2;
  if (h === 'tsunami') return /警報/.test(s) ? 4 : 3; if (h === 'typhoon') return /陸上/.test(s) ? 4 : 3; if (h === 'eq') return /[67]/.test((s + i.text).match(/最大震度\s*\d/) || '') ? 5 : i.sev === 'Extreme' ? 4 : i.sev === 'Severe' ? 3 : 2;
  if (h === 'rain') return /超大豪雨/.test(s) ? 5 : /大豪雨/.test(s) ? 4 : /豪雨/.test(s) ? 3 : 2; if (h === 'flood') return /一級/.test(s) ? 4 : /二級/.test(s) ? 3 : 2;
  if (/紅/.test(s)) return 4; if (/橙/.test(s) || (h === 'slide' && /黃/.test(s))) return 3; if (/黃/.test(s)) return 2;
  return i.sev === 'Extreme' || i.sev === 'Severe' ? 3 : 2;
}
const TWO = [[/氣象署/, 'Central Weather Administration, Taiwan'], [/水利署/, 'Water Resources Agency, Taiwan']];
export function parseTw(b, now) {
  const g = new Map();
  for (const i of b.items) {
    if (i.exp && i.exp <= now) continue; const h = pick(i.ev, TWH), sev = twSev(i, h), k = 'TW|' + (h === 'eq' ? i.id : h), org = (TWO.find(o => o[0].test(i.org || '')) || [0, 'NCDR, Taiwan'])[1];
    const o = g.get(k) || { key: k, src: 'ncdr', c: 'TW', h, label: HAZARD[h][0], sev: 0, time: 0, areas: [], org }; g.set(k, o);
    if (sev > o.sev) { o.sev = sev; o.areas = []; o.org = org; } if (sev === o.sev) o.areas.push(...i.areas.map(a => REGION[a]).filter(a => a && !o.areas.includes(a))); o.time = Math.max(o.time, i.sent || 0);
  }
  return [...g.values()];
}
/* 世界各国（data/world.json） */
export function parseWorld(b, now) {
  const g = new Map();
  for (const i of b.items) {
    if (i.e && i.e <= now) continue; if (/^direct-/.test(i.src || '')) continue;   // 直接読む国（ブラジル・南アフリカ。src/direct.mjs）は、サイトの表示だけに使い、投稿はしない
    const ca = i.c === 'CA', h = HAZARD[i.h] ? i.h : 'other', label = ca ? i.ev[0] : h === 'other' ? 'Severe weather' : HAZARD[h][0], k = i.c + '|' + (ca ? label : h);
    const o = g.get(k) || { key: k, src: 'swic', c: i.c, h, label, sev: 0, time: 0, areas: [], org: (b.cover[i.c] || [])[0] || country(i.c) + ' authorities', via: true, ...((b.cover[i.c] || []).length > 2 ? { ll: b.cover[i.c].slice(1, 3) } : {}) }; g.set(k, o);
    if (i.s > o.sev) { o.sev = i.s; o.areas = []; } if (i.s === o.sev) o.areas = tidy([...o.areas, ...String(i.a || '').split(/ \/ |;/)]); o.time = Math.max(o.time, i.t || 0);
  }
  return [...g.values()];
}

/** 全部の配信を読む。読めなかった配信は ok に入れない（「終わった」と取り違えないため） */
export async function loadOverseas(io, dir) {
  const now = io.now(), out = { items: [], ok: [], errors: [] }, fresh = b => { if (!b || !b.at || b.err || now - b.at > OV.staleMin * MIN) throw new Error('中継のデータが古いか、ありません'); return b; };
  const asia = await readJson(path.join(dir, 'asia.json')) || {}, world = await readJson(path.join(dir, 'world.json'));
  const jobs = { nws: async () => parseUs(await get(io, NWS, 'json', 40000), now), hans: async () => parseHans(await get(io, HANS, 'json')), usgs: async () => parseUsgs(await get(io, USGS, 'json'), now), kma: async () => parseKr(fresh(asia.kr)), ncdr: async () => parseTw(fresh(asia.tw), now), swic: async () => { fresh(world); if (now - world.upd > 3 * HOUR) throw new Error('WMO のまとめが3時間以上更新されていません'); return parseWorld(world, now); } };
  await Promise.all(Object.entries(jobs).map(async ([k, f]) => { try { out.items.push(...await f()); out.ok.push(k); } catch (e) { out.errors.push(k + ': ' + String((e && e.message) || e).slice(0, 160)); } }));
  return out;
}

export const emptyOv = () => ({ base: {}, ep: {}, digestAt: 0, posts: [] });
const instant = i => i.sev >= 4 || i.h === 'eq' || i.h === 'tsunami';

/** 何を投稿するかを決める（通信しない）。はじめて読めた配信は、いま出ているものを「すでに出ているもの」として覚えるだけ */
export function decideOverseas(read, prev, { now, minLevel = 3, perDay = OV.maxPerDay }) {
  const ov = JSON.parse(JSON.stringify(prev || emptyOv())), fresh = [], here = new Set();
  for (const i of read.items) {
    if (i.sev < minLevel) continue; here.add(i.key); const ep = ov.ep[i.key];
    if (!ov.base[i.src]) { ov.ep[i.key] = { src: i.src, max: i.sev, seen: now }; continue; }
    if (ep) ep.seen = now;
    if (!ep || i.sev > ep.max) fresh.push({ ...i, up: !!ep });
  }
  for (const s of read.ok) ov.base[s] = ov.base[s] || now;
  for (const [k, e] of Object.entries(ov.ep)) if (!here.has(k) && read.ok.includes(e.src) && now - e.seen > (e.src === 'usgs' ? 24 : OV.endHours) * HOUR) delete ov.ep[k];
  ov.posts = ov.posts.filter(t => now - t < 24 * HOUR);
  const by = new Map(), posts = []; for (const i of fresh.filter(instant)) { const k = i.src === 'usgs' ? i.key : i.c; by.set(k, [...(by.get(k) || []), i]); }
  for (const items of by.values()) posts.push({ type: items[0].src === 'usgs' ? 'quake' : 'country', level: Math.max(...items.map(i => i.sev)), items: items.sort((a, b) => b.sev - a.sev) });
  posts.sort((a, b) => b.level - a.level);
  const slow = fresh.filter(i => !instant(i));
  if (slow.length && now - ov.digestAt >= OV.digestMin * MIN - 90000) posts.push({ type: new Set(slow.map(i => i.c)).size > 1 ? 'digest' : 'country', slow: true, level: Math.max(...slow.map(i => i.sev)), items: slow });
  const room = Math.max(0, Math.min(OV.maxPerRun, perDay - ov.posts.length));
  return { ov, posts: posts.slice(0, room), held: posts.slice(room), waiting: slow.length && !posts.some(p => p.slow) ? slow.length : 0 };
}
export function commitOverseas(ov, post, now) { for (const i of post.items) ov.ep[i.key] = { src: i.src, max: i.sev, seen: now }; if (post.slow) ov.digestAt = now; ov.posts.push(now); }
