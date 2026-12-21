// 気象庁の公開データを読みに行く部分。読み取り方（Core）はサイト本体と同じものを使う。
import { Core } from './site-core.mjs';

export const FEED = 'https://www.data.jma.go.jp/developer/xml/feed/';
export const QUAKE_LIST = 'https://www.jma.go.jp/bosai/quake/data/list.json';
export const DETAIL = /^https:\/\/www\.data\.jma\.go\.jp\/developer\/xml\/data\/[\w.-]+\.xml$/;
export const FEEDS = ['eqvol', 'extra', 'other'];
const UA = 'hinan-watch-bot/1.0 (+https://saigai.hinan.org)';
const MIN = 60000;

export async function get(io, url, type, ms) {
  const c = new AbortController(), tm = setTimeout(() => c.abort(), ms || 25000);
  try {
    const r = await io.fetch(url, { signal: c.signal, headers: { 'user-agent': UA, accept: type === 'json' ? 'application/json' : 'application/xml,text/xml,*/*' } });
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
    return type === 'json' ? await r.json() : await r.text();
  } finally { clearTimeout(tm); }
}

// フィードに載っている発表の、いちばん古い時刻（＝このフィードでどこまでさかのぼれるか）
function oldestOf(xml) {
  const ts = [...xml.matchAll(/<entry>[\s\S]*?<updated>([^<]+)<\/updated>/g)].map(m => Date.parse(m[1])).filter(Number.isFinite);
  return ts.length ? Math.min(...ts) : null;
}

/**
 * 高頻度フィード（毎分更新・数時間分）を読む。前回の実行から間があいて取りこぼしのおそれがあるときだけ、
 * 長期フィード（約7日分・サイズが大きい）も読む。長期フィードは1時間に1回までにしている。
 */
export async function loadFeeds(io, state, first) {
  const now = io.now(), items = [], errors = [], used = [], texts = [];   // texts：読んだフィードの原文（検証用の記録に使う）
  let eqStamp = 0;
  state.longAt = state.longAt || {};
  for (const name of FEEDS) {
    try {
      const xml = await get(io, FEED + name + '.xml', 'text');
      const list = Core.parseAtom(xml); eqStamp = Math.max(eqStamp, list.eqStamp || 0); items.push(...list); used.push(name); texts.push({ feed: name, xml });
      const oldest = oldestOf(xml), last = state.lastRunAt || 0;
      const gap = first || oldest == null || oldest > last - 5 * MIN;   // 前回の実行より後の分しか載っていない＝間が抜けているかもしれない
      if (gap && now - (state.longAt[name] || 0) >= 55 * MIN) {
        const lx = await get(io, FEED + name + '_l.xml', 'text', 60000);
        const ll = Core.parseAtom(lx); eqStamp = Math.max(eqStamp, ll.eqStamp || 0); items.push(...ll); used.push(name + '_l'); texts.push({ feed: name + '_l', xml: lx });
        state.longAt[name] = now;
      }
    } catch (e) { errors.push(name + ': ' + msg(e)); }
  }
  return { items, eqStamp, errors, used, texts };
}

export async function loadQuakes(io) { return Core.parseQuakes(await get(io, QUAKE_LIST, 'json')); }

/**
 * 投稿の前に、電文の本体で「訓練・試験ではないこと」「取り消されていないこと」を確かめる。
 * @returns {{ ok, why?, xml? }}  読めなかったときは例外（次の実行でもう一度確かめる）
 */
export async function verify(io, it) {
  if (it.type !== 'atom') return { ok: true };   // 地震情報一覧は公開用にまとめられたもの
  if (!DETAIL.test(it.raw || '')) return { ok: false, why: 'no-detail' };
  const xml = await get(io, it.raw, 'text');
  const status = (xml.match(/<Status>\s*([^<]*?)\s*<\/Status>/) || [])[1], info = (xml.match(/<InfoType>\s*([^<]*?)\s*<\/InfoType>/) || [])[1];
  if (status !== '通常') return { ok: false, why: 'drill', status: status || '(不明)' };
  if (info === '取消') return { ok: false, why: 'cancelled' };
  return { ok: true, xml };
}

export const parseTsunami = xml => Core.parseTsunami(xml);
const msg = e => (e && e.name === 'AbortError') ? '時間切れ' : String((e && e.message) || e);
