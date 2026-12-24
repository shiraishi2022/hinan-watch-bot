// 検証用の記録。投稿の判断とは別に、あとから精度や通知漏れを確かめられるよう、次のものを残す。
//   1. 気象庁の発表の控え   feed/日付/時分秒.jsonl.gz   … 読んだフィードに載っていた発表のうち、まだ控えていないもの全件（1件1行）
//                          xml/日付/電文名.gz          … 危険度3以上の発表の電文本体（gzip）
//   1c. 気象庁の地震一覧     quakes/日付/時分秒.jsonl.gz … 地震一覧（list.json）に載っていた情報のうち、まだ控えていないもの全件（1件1行、書かれているとおり）
//   2. 実行ごとの記録        runs/日付/時分秒.json       … 5分ごとの実行1回につき1つ（読めたもの・件数・失敗）
//   3. 1時間ごとの状態       snapshots/日付/時.json      … 毎正時に「その時刻に出ていたもの」を、サイトと同じ決め方で求めたもの
// これらは置き場所（ARCHIVE_DIR、既定 archive-new）に新しいファイルとして書き、tools/archive-branch.sh が
// 月ごとの archive-年-月 ブランチに足す（書いたファイルをあとで書き換えることはない）。
// どこまで控えたかは、data ブランチの record.json に小さく残す。日付と時刻はすべて日本時間。
// 記録に失敗しても、投稿の処理は止めない（呼び出す側で例外を受け止める）。
import path from 'node:path';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { DOMParser } from '@xmldom/xmldom';
import { Core, SITE_CORE_DIGEST } from './site-core.mjs';
import { stateKey, snapshot, parseWarnXml, latestTelegrams, inPrefFill, SITE_RULES_DIGEST } from './site-rules.mjs';
import { get, FEED, FEEDS, DETAIL, QUAKE_LIST } from './jma.mjs';

const MIN = 60000, HOUR = 3600000, DAY = 24 * HOUR;
export const LIMITS = { bodiesPerRun: 40, bodyTries: 6, bodyKeepDays: 3, backfillHours: 6, budgetMs: 150000, slackMs: 30 * MIN };

const jst = ms => new Date(ms + 9 * HOUR).toISOString().replace('Z', '+09:00');
const dayOf = ms => jst(ms).slice(0, 10);
const hourOf = ms => jst(ms).slice(11, 13);
const stamp = ms => jst(ms).slice(11, 19).replace(/:/g, '');
const fileName = url => url.split('/').pop();
const family = feed => feed.replace(/_l$/, '');

/** フィードの原文から、発表を1件ずつ取り出す（判定はしない。書かれているとおりに残す） */
export function rawEntries(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return Array.from(doc.getElementsByTagName('entry')).map(e => {
    const g = n => { const x = e.getElementsByTagName(n)[0]; return x ? x.textContent.trim() : ''; };
    return { title: g('title'), url: g('id'), updated: g('updated'), author: g('name'), content: g('content'), t: Date.parse(g('updated')) };
  }).filter(r => r.url && !isNaN(r.t));
}

/** 置き場所に新しいファイルを書く */
async function put(adir, rel, data) {
  const f = path.join(adir, rel); await mkdir(path.dirname(f), { recursive: true }); await writeFile(f, data);
}

/**
 * 1. 発表の控え。フィードの系統（eqvol・extra・other）ごとに「どの時刻まで控えたか」を覚えておき、それより新しい発表を控える。
 *    高頻度フィードだけでは前回との間が抜けているとき（はじめても含む）は、その系統の長期フィード（約7日分）も読む。
 */
async function archiveFeeds(io, meta, texts, adir, t0, res) {
  meta.hw = meta.hw || {}; meta.recent = meta.recent || {};
  const parsed = texts.map(x => ({ ...x, entries: rawEntries(x.xml) }));
  for (const fam of FEEDS) {
    const got = parsed.filter(x => family(x.feed) === fam);
    if (!got.length || got.some(x => x.feed === fam + '_l')) continue;
    const ts = got.flatMap(x => x.entries.map(r => r.t)), oldest = ts.length ? Math.min(...ts) : null;
    if (oldest == null || (meta.hw[fam] != null && oldest <= meta.hw[fam])) continue;   // 空のとき、または前回の続きから載っているときは読まない
    try { const xml = await get(io, FEED + fam + '_l.xml', 'text', 60000); texts.push({ feed: fam + '_l', xml }); parsed.push({ feed: fam + '_l', xml, entries: rawEntries(xml) }); res.long.push(fam + '_l'); }
    catch (e) { res.problems.push(fam + '_l が読めませんでした（控えに抜けがあるかもしれません）'); }
  }
  const rows = [];
  for (const fam of FEEDS) {
    const got = parsed.filter(x => family(x.feed) === fam); if (!got.length) continue;
    const hw = meta.hw[fam], recent = new Set(Object.keys(meta.recent[fam] || {})), seen = new Set();
    let top = hw == null ? -Infinity : hw;
    for (const x of got) {
      const judged = new Map(Core.parseAtom(x.xml).map(it => [it.raw, it]));   // サイトと同じ判定（地震の速報など、判定しない発表もある）
      for (const r of x.entries) {
        top = Math.max(top, r.t);
        const name = fileName(r.url);
        if (seen.has(name) || recent.has(name) || (hw != null && r.t <= hw - LIMITS.slackMs)) continue;
        seen.add(name);
        const it = judged.get(r.url);
        rows.push({ feed: x.feed, updated: jst(r.t), title: r.title, author: r.author, content: r.content, url: r.url, id: it ? it.id : null, cat: it ? it.cat : null, sev: it ? it.sev : null, pref: it && it.pref != null ? it.pref : null, _t: r.t });
      }
    }
    if (top > -Infinity) {
      meta.hw[fam] = top;
      const keep = {}; for (const x of got) for (const r of x.entries) if (r.t > top - 2 * LIMITS.slackMs) keep[fileName(r.url)] = r.t;
      for (const [k, v] of Object.entries(meta.recent[fam] || {})) if (v > top - 2 * LIMITS.slackMs) keep[k] = v;
      meta.recent[fam] = keep;
    }
  }
  rows.sort((a, b) => a._t - b._t);
  if (rows.length) await put(adir, 'feed/' + dayOf(t0) + '/' + stamp(t0) + '.jsonl.gz', gzipSync(rows.map(({ _t, ...r }) => JSON.stringify(r)).join('\n') + '\n'));
  return rows;
}

/** 電文本体を読む（同じ実行の中では1回だけ）。危険度3以上なら控えにも足す */
function bodies(io, meta, adir, res) {
  meta.bodies = meta.bodies || {};
  const cache = new Map();
  const read = async (url, t, sev) => {
    if (!cache.has(url)) cache.set(url, get(io, url, 'text', 25000));
    const xml = await cache.get(url), name = fileName(url);
    if (sev >= 3 && !meta.bodies[name]) { await put(adir, 'xml/' + dayOf(t) + '/' + name + '.gz', gzipSync(xml)); meta.bodies[name] = t; res.bodies.saved++; }
    return xml;
  };
  return read;
}

/** 1b. 危険度3以上の発表の電文本体を控える。読めなかったものは次の実行でもう一度（何度か・数日まで） */
async function archiveBodies(io, meta, added, read, deadline, res) {
  const want = (meta.pending || []).concat(added.filter(r => r.sev >= 3 && DETAIL.test(r.url)).map(r => ({ url: r.url, t: r._t, tries: 0 })));
  const next = [], seen = new Set(); let n = 0;
  for (const p of want) {
    const name = fileName(p.url);
    if (seen.has(name) || meta.bodies[name]) continue; seen.add(name);
    if (n >= LIMITS.bodiesPerRun || io.now() > deadline) { next.push(p); continue; }   // 多すぎるときは次の実行へ
    n++;
    try { await read(p.url, p.t, 3); }
    catch (e) {
      res.bodies.failed++;
      if (p.tries + 1 < LIMITS.bodyTries && io.now() - p.t < LIMITS.bodyKeepDays * DAY) next.push({ ...p, tries: p.tries + 1 }); else res.bodies.dropped++;
    }
  }
  meta.pending = next; res.bodies.pending = next.length;
  for (const [k, v] of Object.entries(meta.bodies)) if (io.now() - v > (LIMITS.bodyKeepDays + 1) * DAY) delete meta.bodies[k];
}

/**
 * 1c. 気象庁の地震一覧（震源・規模・最大震度・市区町村ごとの震度）。いま載っているもののうち、まだ控えていないものを、書かれているとおりに残す。
 *     はじめての実行では、一覧に残っている過去の分もすべて控える。同じ情報でも中身が変わったら、もう一度控える。
 *     読めなかったときは注意を残すだけで、次の実行でまとめて控える。
 */
async function archiveQuakes(io, meta, adir, t0, res) {
  let list;
  try { list = await get(io, QUAKE_LIST, 'json'); if (!Array.isArray(list)) throw new Error('形式が違います'); }
  catch (e) { res.problems.push('気象庁の地震一覧が読めませんでした（次の実行で控えます）'); return; }
  if (!list.length) return;
  const known = new Set(meta.quakes || []), keys = new Set(), rows = [];
  for (const e of list) {
    const line = JSON.stringify(e), k = createHash('sha256').update(line).digest('base64url').slice(0, 10);
    if (keys.has(k)) continue; keys.add(k);
    if (!known.has(k)) rows.push(line);
  }
  if (rows.length) await put(adir, 'quakes/' + dayOf(t0) + '/' + stamp(t0) + '.jsonl.gz', gzipSync(rows.reverse().join('\n') + '\n'));   // 一覧は新しい順なので、古い順に直す
  meta.quakes = [...keys];   // 一覧から消えたものは、覚えておかなくてよい
  res.quakes = rows.length;
}

// サイトが発表を取り込むときと同じく、同じ発表が別の形式で重なって届いたもの（3分以内）は最初の1件だけにする
function ingest(lists) {
  const items = new Map(), dup = new Map();
  for (const list of lists) for (const it of list) {
    if (items.has(it.id)) continue;
    if (it.dupKey) { const arr = dup.get(it.dupKey) || []; if (arr.some(v => Math.abs(v - it.time) <= 180000)) continue; arr.push(it.time); dup.set(it.dupKey, arr); }
    items.set(it.id, it);
  }
  return [...items.values()];
}

const brief = it => ({ id: it.id, kind: it.kind, place: it.place, pref: it.pref, cat: it.cat, sev: it.sev, time: jst(it.time), head: it.head, text: String(it.text || '').slice(0, 200), url: it.raw || it.url });

/**
 * 3. 時刻 at に出ていたもの（サイトの時刻スライダーで at を選んだときと同じ決め方）。
 *    at から24時間さかのぼった発表のうち、官署と種類ごとに最新の1件を「出ていたもの」とする。
 */
export async function makeSnapshot(io, read, lists, at, info) {
  const win = ingest(lists).filter(it => it.region === 'jp' && it.time <= at && it.time > at - DAY);
  const snap = snapshot(win, at), state = snap.filter(it => stateKey(it) != null);
  const pref = {}, muni = {}, problems = [];
  for (const it of state) if (inPrefFill(it)) pref[it.pref] = Math.max(pref[it.pref] || 0, it.sev);
  let tsunami = {};
  const tsu = state.find(it => stateKey(it) === 'tsunami');
  if (tsu && tsu.sev >= 3 && DETAIL.test(tsu.raw || '')) {
    try { tsunami = Core.parseTsunami(await read(tsu.raw, tsu.time, tsu.sev)); } catch (e) { problems.push('津波の電文本体が読めませんでした'); }
  }
  for (const it of latestTelegrams(snap)) {   // 市区町村ごと：危険度3以上の電文だけ本体を読む（2以下の電文には警報が含まれない）
    if (it.sev < 3) continue;
    try {
      const w = parseWarnXml(await read(it.raw, it.time, it.sev));
      for (const k in w) {
        if (w[k].lv < 3) continue;
        const o = muni[k] || (muni[k] = { lv: 0, kinds: [] });
        o.lv = Math.max(o.lv, w[k].lv); for (const x of w[k].kinds) if (!o.kinds.includes(x)) o.kinds.push(x);
      }
    } catch (e) { problems.push('電文本体が読めませんでした（' + it.place + '）'); }
  }
  const count = [0, 0, 0, 0, 0]; for (const it of state) if (it.sev >= 1) count[it.sev - 1]++;
  return {
    at: jst(at), made: jst(io.now()), late: io.now() - at > 15 * MIN,
    rules: { siteCore: SITE_CORE_DIGEST, siteRules: SITE_RULES_DIGEST },
    sources: info.sources, partial: !!info.partial || problems.length > 0, problems,
    count: { inEffect: state.length, bySev: count },
    pref, tsunami, muni,
    inEffect: state.filter(it => it.sev >= 3).map(brief),
    note: 'pref：県単位の発表（警報・注意報、気象情報、土砂災害警戒情報、洪水予報など）の最大の危険度（県の番号はJISコード順の0〜46）。tsunami：最新の津波警報・注意報の電文本体による県ごとの危険度。muni：危険度3以上の電文本体による市区町村ごとの警報（政令市は市にまとめる）。地震の震度と噴火警報の県への割り当ては含まない。count.bySev：出ていたものの危険度1〜5ごとの件数。inEffect：出ていたもののうち危険度3以上。'
  };
}

/**
 * 1回分の記録（控えと1時間ごとの状態）。投稿の処理のあとに呼ぶ。
 * @param feeds  loadFeeds の結果（texts：読んだフィードの原文）
 */
export async function record(io, dataDir, adir, feeds, t0) {
  const deadline = io.now() + LIMITS.budgetMs, res = { archived: 0, quakes: null, bodies: { saved: 0, failed: 0, pending: 0, dropped: 0 }, snapshots: [], long: [], problems: [] };
  const mf = path.join(dataDir, 'record.json');
  let meta = {}; try { meta = JSON.parse(await readFile(mf, 'utf8')); } catch (e) { /* はじめて */ }
  await mkdir(adir, { recursive: true }); await writeFile(path.join(adir, '.month'), jst(t0).slice(0, 7));
  const texts = feeds.texts.slice(), read = bodies(io, meta, adir, res);
  // 毎正時のあと最初の実行で、その時刻の状態を作る。24時間さかのぼるため、長期フィードも読む（サイトが過去の時刻を表示するときと同じ）
  const hour = Math.floor(t0 / HOUR) * HOUR, due = !(meta.snapHour >= hour);
  if (due) for (const name of ['extra', 'other']) {
    if (texts.some(x => x.feed === name + '_l')) continue;
    try { texts.push({ feed: name + '_l', xml: await get(io, FEED + name + '_l.xml', 'text', 60000) }); res.long.push(name + '_l'); }
    catch (e) { res.problems.push(name + '_l が読めませんでした'); }
  }
  const added = await archiveFeeds(io, meta, texts, adir, t0, res); res.archived = added.length;
  await archiveBodies(io, meta, added, read, deadline, res);
  await archiveQuakes(io, meta, adir, t0, res);
  if (due) {
    const order = ['eqvol', 'extra', 'other', 'eqvol_l', 'extra_l', 'other_l'];
    const lists = texts.slice().sort((a, b) => order.indexOf(a.feed) - order.indexOf(b.feed)).map(x => Core.parseAtom(x.xml));
    const sources = texts.map(x => x.feed), partial = !['extra', 'other'].every(n => sources.includes(n) || sources.includes(n + '_l'));
    const hours = [hour];   // 実行が止まっていた時間の分も、6時間まではさかのぼって作る（late として印を付ける）
    if (meta.snapHour) for (let h = hour - HOUR; h > meta.snapHour && hours.length <= LIMITS.backfillHours; h -= HOUR) hours.push(h);
    for (const h of hours) {
      if (io.now() > deadline) { res.problems.push('時間が足りず、' + jst(h) + ' の状態は作れませんでした'); continue; }
      const s = await makeSnapshot(io, read, lists, h, { sources, partial });
      await put(adir, 'snapshots/' + dayOf(h) + '/' + hourOf(h) + '.json', JSON.stringify(s, null, 1) + '\n');
      res.snapshots.push(s.at);
    }
    meta.snapHour = hour;
  }
  await mkdir(dataDir, { recursive: true }); await writeFile(mf, JSON.stringify(meta) + '\n');
  return res;
}

/** 2. 実行ごとの記録（1回1つ） */
export async function writeRun(adir, t0, row) {
  await mkdir(adir, { recursive: true }); await writeFile(path.join(adir, '.month'), jst(t0).slice(0, 7));
  await put(adir, 'runs/' + dayOf(t0) + '/' + stamp(t0) + '.json', JSON.stringify(row) + '\n');
}

export { jst };
