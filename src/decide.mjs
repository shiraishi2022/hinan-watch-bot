// 何を投稿するかを決める部分。通信もファイルの読み書きもしない（同じ入力なら必ず同じ結果になる）。
//
// 考え方
//   ・国内の情報のうち、危険度（ひなんウォッチの5段階の目安）が minLevel 以上のものだけを対象にする。
//   ・警報のように「出ている間ずっと続く」情報は、出たとき・強まったとき・対象の現象が増えたときだけ投稿し、
//     内容が変わらない続報は投稿しない。解除されたら、次に出たときにまた投稿する。
//   ・記録的短時間大雨情報のように「その都度の出来事」は、同じ地域について一定時間は1回だけ投稿する。
//   ・動かし始める前に出ていた情報、古くなった情報は投稿しない（状況の把握にだけ使う）。

export const DEFAULTS = {
  minLevel: 3,              // この危険度以上を投稿する
  excludeCats: ['marine'],  // 投稿しない種別（海上警報は船舶向けで件数が多いため、はじめは外している）
  maxAgeMin: 120,           // 発表からこの分数を過ぎたものは投稿しない
  quakeWaitMin: 10,         // 震度速報だけの段階では、震源の情報が出るのをこの分数まで待つ
  repeatGapMin: 60,         // 同じ地域の「強まった」「現象が増えた」を続けて投稿するときの最短の間隔
  episodeTtlHours: 36,      // 続報がこの時間なければ、その地域の状況の記録を消す
  seenDays: 10,             // 判断済みの記録を残す日数（気象庁の長期フィードは約7日分）
  maxPerRun: 4,             // 1回の実行で投稿する最大数
  maxPerDay: 40             // 24時間に投稿する最大数（Instagram 側の上限より少なくしておく）
};

const MIN = 60000, HOUR = 3600000;
const norm = s => String(s || '').replace(/\s+/g, '');

// 訓練・試験の電文らしいものは投稿しない（このあと電文本体でも確かめる）
export const looksLikeDrill = it => /訓練/.test([it.kind, it.head, it.text].join(' ')) || /試験|テスト/.test([it.kind, it.head].join(' '));

// 気象警報の文面から、警戒を呼びかけている現象を取り出す（例：「暴風雪や高波に警戒」→ 暴風雪・高波）
export function phenomena(it) {
  const out = [];
  for (const sen of String(it.text || '').split('。')) {
    if (!sen || /解除/.test(sen) || !/警戒|特別警報|危険警報/.test(sen)) continue;
    for (const m of sen.matchAll(/土砂災害|低い土地の浸水|河川の増水|河川の氾濫|氾濫|大雨|洪水|暴風雪|暴風|大雪|高波|高潮|波浪|なだれ|着雪|落雷|竜巻/g)) if (!out.includes(m[0])) out.push(m[0]);
  }
  return out;
}

// 見出しから地域の名前を取り出す（例：「石川県気象警報・注意報」→ 石川県）
const R06 = /^気象(特別)?警報・注意報（.+）$/;

// 同じ電文の別の形式（気象特別警報・警報・注意報／気象警報・注意報（Ｈ２７）など）を見分けるための短い印
export function twinKey(it) { if (!it.dupKey) return null; let h = 0x811c9dc5; for (const ch of it.dupKey) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36) + '|' + it.time; }

export function areaOf(it) {
  const h = norm(it.head);
  if (it.cat === 'warn') return h.replace(/気象(特別警報・)?警報・注意報$|気象特別警報報知$/, '') || h;
  if (it.kind === '土砂災害警戒情報') return h.replace(/土砂災害警戒情報.*$/, '') || h;
  if (it.kind === '指定河川洪水予報') return h.replace(/氾濫(注意|警戒|危険|発生)情報.*$|洪水予報.*$|洪水警報.*$/, '') || h;
  if (it.kind === '記録的短時間大雨情報') return h.replace(/記録的短時間大雨情報.*$/, '') || h;
  if (it.cat === 'volcano') return (h.match(/^(?:火山名)?(.+?)(?:噴火警報|噴火予報|噴火速報|火口周辺警報|降灰予報)/) || [])[1] || h;
  if (it.cat === 'heat') return h.replace(/熱中症(特別)?警戒(アラート|情報).*$/, '') || h;
  return h;
}

// 情報の種類ごとの扱い。null は「投稿の対象にしない」
export function policy(it) {
  if (it.type === 'quake') return { key: 'quake|' + it.id, mode: 'once' };
  if (it.type === 'kind') return { key: 'kind|' + it.kind, mode: 'event', quietMin: 60 };
  if (it.type !== 'atom') return null;
  if (it.cat === 'warn' && R06.test(it.kind || '')) return null;   // 現象ごとの新しい形式（Ｒ０６）の警報・注意報は、同じ内容の総合の電文と重なるので使わない（単独で来ると「注意報」1つで地域全体の解除と見誤るため）
  const area = areaOf(it);
  switch (it.cat) {
    case 'warn': return { key: 'warn|' + area, mode: 'state', group: 'warn' };
    case 'tsunami': return it.kind === '津波警報・注意報・予報' ? { key: 'tsunami', mode: 'state', always: true } : null;   // 津波情報（観測値など）の続報は数が多いので対象外
    case 'volcano':
      if (/噴火警報/.test(it.kind)) return { key: 'volcano|' + area, mode: 'state' };
      return { key: 'volcano-ev|' + it.kind + '|' + area, mode: 'event', quietMin: 30 };
    case 'rain':
      if (it.kind === '土砂災害警戒情報') return { key: 'dosha|' + area, mode: 'state', group: 'dosha' };
      if (it.kind === '指定河川洪水予報') return { key: 'river|' + area, mode: 'state', group: 'river' };
      if (it.kind === '記録的短時間大雨情報') return { key: 'kiroku|' + area, mode: 'event', quietMin: 120 };
      if (/顕著な大雨/.test(it.kind)) return { key: 'kencho|' + area, mode: 'event', quietMin: 180 };
      return { key: 'rain|' + it.kind + '|' + area, mode: 'event', quietMin: 180 };
    case 'heat': return { key: 'heat|' + area, mode: 'event', quietMin: 720 };
    default: return { key: it.cat + '|' + it.kind + '|' + area, mode: 'event', quietMin: 180 };
  }
}

export function emptyState(now) {
  return { version: 1, since: now, seen: {}, ep: {}, posts: [] };
}

// 同じ発表が別の形式で重ねて届くもの（3分以内・同じ文面）は最初の1件だけにする。サイト本体と同じ扱い
export function dedupe(items) {
  const dup = new Map(), ids = new Set(), out = [];
  for (const it of items) {
    if (ids.has(it.id)) continue;
    if (it.dupKey) { const arr = dup.get(it.dupKey) || []; if (arr.some(v => Math.abs(v - it.time) <= 180000)) continue; arr.push(it.time); dup.set(it.dupKey, arr); }
    ids.add(it.id); out.push(it);
  }
  return out;
}

/**
 * @param items  サイト本体と同じ読み取り方で得た項目（国内・世界まじり）
 * @param prev   前回までの状態（書き換えない）
 * @param opts   { now, cfg }
 * @returns {{ state, cands, deferred, notes }}
 *   state    … 投稿しないと決めた分までを反映した状態
 *   cands    … 投稿の候補。成功したら commit(state, cand, now) で状態に反映する
 *   deferred … 次の実行まで待つもの（震源の情報待ちの地震）
 *   notes    … 記録用（見送りの理由など）
 */
export function decide(items, prev, opts) {
  const now = opts.now, cfg = { ...DEFAULTS, ...(opts.cfg || {}) };
  const state = JSON.parse(JSON.stringify(prev));
  const notes = [], deferred = [], tent = new Map();   // tent: この回で投稿しようとしている地域ごとの候補
  const twins = new Map(); for (const v of Object.values(state.seen)) if (v.k) twins.set(v.k, v);   // 前の回までに見た電文（別の形式で来たものも同じとみなす）
  const mark = (it, why, extra) => { state.seen[it.id] = { t: it.time, d: why, ...(twinKey(it) ? { k: twinKey(it) } : {}), ...(extra || {}) }; notes.push({ id: it.id, why, level: it.sev, kind: it.kind || it.ttl || '', area: it.type === 'atom' ? areaOf(it) : (it.anm || ''), time: it.time }); };
  const list = dedupe(items.filter(it => it && it.region === 'jp' && Number.isFinite(it.time) && it.time <= now + 5 * MIN)).sort((a, b) => a.time - b.time || (a.id < b.id ? -1 : 1));

  for (const it of list) {
    const pol = policy(it); if (!pol) continue;
    if (cfg.excludeCats.includes(it.cat)) continue;
    const sev = it.sev | 0, rec = state.seen[it.id] || (twinKey(it) && twins.get(twinKey(it))), t = tent.get(pol.key);
    const ep = t ? t.ep : state.ep[pol.key];

    if (pol.mode === 'once') {   // 地震：1つの地震につき1回。あとから震度が上がったときだけもう一度
      if (sev < cfg.minLevel) continue;
      if (rec && (rec.lv || 0) >= sev) continue;
      if (looksLikeDrill(it)) { mark(it, 'drill', { lv: sev }); continue; }
      if (it.time < state.since) { mark(it, 'before-start', { lv: sev }); continue; }
      if (now - it.time > cfg.maxAgeMin * MIN) { mark(it, 'too-old', { lv: sev }); continue; }
      if (it.ttl === '震度速報' && now - it.time < cfg.quakeWaitMin * MIN) { deferred.push({ id: it.id, why: 'wait-epicenter', time: it.time }); continue; }
      tent.set(pol.key, { pol, it, ids: [it.id], sev, ep: { level: sev, max: sev, sig: [], postedAt: it.time, lastAt: it.time }, update: !!rec });
      continue;
    }

    if (rec) continue;   // 判断済み
    if (!t && ep && it.time < ep.lastAt) { state.seen[it.id] = { t: it.time, d: 'older', ...(twinKey(it) ? { k: twinKey(it) } : {}) }; continue; }   // その地域の最新の状況より古い発表（あとから見えた別の形式など）は、状況を巻き戻さない

    if (pol.mode === 'state') {
      if (sev < cfg.minLevel) {   // 解除・引き下げ
        if (t && it.time >= t.it.time) { for (const id of t.ids) { const x = list.find(v => v.id === id); if (x) mark(x, 'lifted-before-post'); } tent.delete(pol.key); delete state.ep[pol.key]; }
        else if (!t && ep && it.time >= ep.lastAt) delete state.ep[pol.key];
        continue;
      }
      if (looksLikeDrill(it)) { mark(it, 'drill'); continue; }
      const sig = pol.group === 'warn' ? Object.keys(it.fx || {}).filter(k => it.fx[k] >= cfg.minLevel).sort() : [];
      const gap = ep ? it.time - ep.postedAt : Infinity, fresh = ep ? sig.filter(k => !ep.sig.includes(k)) : sig;
      const want = !ep || !!pol.always || (sev > ep.level && (sev > ep.max || gap >= cfg.repeatGapMin * MIN)) || (fresh.length > 0 && gap >= cfg.repeatGapMin * MIN);
      const next = { level: sev, max: Math.max(sev, ep ? ep.max : 0), sig: ep ? [...new Set([...ep.sig, ...sig])].sort() : sig, postedAt: want ? it.time : ep.postedAt, lastAt: it.time };
      if (t) {   // この回ですでに候補がある地域：最新の文面に差し替えて1件にまとめる
        t.ids.push(it.id); t.it = it; t.sev = sev; t.ep = { ...next, postedAt: it.time }; t.why = t.why === 'onset' ? 'onset' : (want ? reason(ep, sev, fresh) : t.why);
        continue;
      }
      if (!want) { state.ep[pol.key] = next; mark(it, 'followup'); continue; }
      if (it.time < state.since || now - it.time > cfg.maxAgeMin * MIN) { state.ep[pol.key] = next; mark(it, it.time < state.since ? 'before-start' : 'too-old'); continue; }
      tent.set(pol.key, { pol, it, ids: [it.id], sev, ep: next, why: reason(ep, sev, fresh) });
      continue;
    }

    // mode === 'event'
    if (sev < cfg.minLevel) continue;
    if (looksLikeDrill(it)) { mark(it, 'drill'); continue; }
    const want = !ep || it.time - ep.postedAt >= pol.quietMin * MIN || sev > ep.max;
    const next = { level: sev, max: Math.max(sev, ep ? ep.max : 0), sig: [], postedAt: want ? it.time : ep.postedAt, lastAt: it.time };
    if (t) { t.ids.push(it.id); if (sev > t.sev) { t.it = it; t.sev = sev; } t.ep = { ...next, postedAt: t.ep.postedAt }; continue; }
    if (!want) { state.ep[pol.key] = next; mark(it, 'followup'); continue; }
    if (it.time < state.since || now - it.time > cfg.maxAgeMin * MIN) { state.ep[pol.key] = next; mark(it, it.time < state.since ? 'before-start' : 'too-old'); continue; }
    tent.set(pol.key, { pol, it, ids: [it.id], sev, ep: next, why: ep ? 'again' : 'onset' });
  }

  // 古い記録の片づけ
  for (const k of Object.keys(state.ep)) if (now - state.ep[k].lastAt > cfg.episodeTtlHours * HOUR) delete state.ep[k];
  for (const k of Object.keys(state.seen)) if (now - state.seen[k].t > cfg.seenDays * 24 * HOUR) delete state.seen[k];
  state.posts = (state.posts || []).filter(p => now - p < 24 * HOUR);

  const cands = [...tent.entries()].map(([key, t]) => ({ key, group: t.pol.group || null, mode: t.pol.mode, item: t.it, ids: t.ids, level: t.sev, ep: t.ep, why: t.update ? 'update' : (t.why || 'onset') }));
  cands.sort((a, b) => b.level - a.level || a.item.time - b.item.time);
  return { state, cands, deferred, notes };
}

/**
 * いま出ている（解除されていない）警報などを、改めて投稿の候補にする。利用者が手動で頼んだときだけ使う。
 * 「出ている間ずっと続く」種類（警報・土砂災害警戒情報・洪水予報・噴火警報・津波）について、地域ごとに最新の発表を見て、
 * 危険度が minLevel 以上のままなら候補にする。古すぎる発表（maxAgeHours より前）、投稿済みの発表、訓練は除く。
 * @param opts { now, cfg, skip: この回ですでに候補になっている地域, maxAgeHours }
 */
export function current(items, state, opts) {
  const now = opts.now, cfg = { ...DEFAULTS, ...(opts.cfg || {}) }, maxAge = (opts.maxAgeHours || 12) * HOUR, skip = new Set(opts.skip || []);
  const latest = new Map(), cands = [], notes = [];
  for (const it of dedupe(items.filter(it => it && it.region === 'jp' && Number.isFinite(it.time) && it.time <= now + 5 * MIN))) {
    const pol = policy(it); if (!pol || pol.mode !== 'state' || cfg.excludeCats.includes(it.cat)) continue;
    const cur = latest.get(pol.key);
    if (!cur || it.time > cur.it.time || (it.time === cur.it.time && it.id > cur.it.id)) latest.set(pol.key, { pol, it });
  }
  for (const [key, { pol, it }] of latest) {
    const sev = it.sev | 0, ep = state.ep[key], rec = state.seen[it.id];
    if (skip.has(key) || sev < cfg.minLevel) continue;                       // この回の候補にある／解除・引き下げ済み
    if (rec && rec.d === 'posted') { notes.push({ key, why: 'already' }); continue; }
    if (looksLikeDrill(it)) { notes.push({ key, why: 'drill' }); continue; }
    if (now - it.time > maxAge) { notes.push({ key, why: 'too-old' }); continue; }
    const sig = pol.group === 'warn' ? Object.keys(it.fx || {}).filter(k => it.fx[k] >= cfg.minLevel).sort() : [];
    cands.push({ key, group: pol.group || null, mode: 'state', item: it, ids: [it.id], level: sev,
      ep: { level: sev, max: Math.max(sev, ep ? ep.max : 0), sig: [...new Set([...(ep ? ep.sig : []), ...sig])].sort(), postedAt: it.time, lastAt: Math.max(it.time, ep ? ep.lastAt : 0) }, why: 'current' });
  }
  cands.sort((a, b) => b.level - a.level || a.item.time - b.item.time);
  return { cands, notes };
}

function reason(ep, sev, fresh) { return !ep ? 'onset' : sev > ep.level ? 'raised' : fresh.length ? 'added' : 'again'; }

// 候補を投稿の単位にまとめる。同じ種類・同じ危険度の候補が2件以上あれば、1つの投稿（まとめ）にする
export function plan(cands, state, opts) {
  const now = opts.now, cfg = { ...DEFAULTS, ...(opts.cfg || {}) };
  const buckets = new Map(), posts = [];
  for (const c of cands) {
    if (!c.group) { posts.push({ type: 'single', level: c.level, cands: [c] }); continue; }
    const k = c.group + '|' + c.level;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(c);
  }
  for (const [k, arr] of buckets) posts.push(arr.length === 1 ? { type: 'single', level: arr[0].level, cands: arr } : { type: 'digest', group: k.split('|')[0], level: arr[0].level, cands: arr.sort((a, b) => (a.item.pref == null ? 99 : a.item.pref) - (b.item.pref == null ? 99 : b.item.pref) || a.item.time - b.item.time) });   // まとめの中は北から南の順
  posts.sort((a, b) => b.level - a.level || time(a) - time(b));
  const used = (state.posts || []).filter(p => now - p < 24 * HOUR).length;
  const room = Math.max(0, Math.min(cfg.maxPerRun, cfg.maxPerDay - used, opts.quotaLeft == null ? Infinity : opts.quotaLeft));
  return { posts: posts.slice(0, room), held: posts.slice(room) };   // held は次の実行でもう一度候補になる（古くなれば見送り）
}
const time = p => Math.max(...p.cands.map(c => c.item.time));

// 投稿できた候補を状態に反映する
export function commit(state, cand, now, extra) {
  for (const id of cand.ids) state.seen[id] = { t: cand.item.time, d: 'posted', ...(cand.mode === 'once' ? { lv: cand.level } : {}), ...(extra || {}) };
  const tk = twinKey(cand.item); if (tk && state.seen[cand.item.id]) state.seen[cand.item.id].k = tk;
  if (cand.mode !== 'once') state.ep[cand.key] = cand.ep;
  return state;
}
// 確認の結果、投稿しないと決めた候補（訓練の電文だった、取り消された、など）
export function reject(state, cand, why) {
  for (const id of cand.ids) state.seen[id] = { t: cand.item.time, d: why, ...(cand.mode === 'once' ? { lv: cand.level } : {}) };
  return state;
}
