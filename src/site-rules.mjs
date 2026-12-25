// このファイルは tools/sync-site-core.mjs が、サイト本体（ひなんウォッチ）から取り出して作ったものです。
// 手で書き換えないでください。サイトの判定を変えたときは、もう一度 sync-site-core.mjs を実行します。
// 中身：その時刻に出ていたものの決め方（官署と種類ごとに最新の1件）と、電文本体から市区町村ごとの警報を読む部分。
// 取り出した内容の指紋: a69a20b31cedca89
import { DOMParser } from '@xmldom/xmldom';

const ST = { minSev: 1 };   // サイトの「重要度の絞り込み」は使わない（すべて残す）

const PREF_CATS = { warn: 1, rain: 1, tornado: 1, wxinfo: 1, heat: 1, typhoon: 1 };

const inPrefFill = it => (it.type === 'atom' || it.demo) && it.pref != null && PREF_CATS[it.cat];

function stateKey(it) {
  if (it.region !== 'jp') return null;
  if (inPrefFill(it)) {
    const river = /洪水予報/.test(it.kind || '') ? String(it.title || '').replace(/[【】]/g, '').replace(/(氾濫|洪水).*$/, '') : '';   // 洪水予報は川ごと
    return (it.pref == null ? '' : it.pref) + '|' + it.place + '|' + (it.cat === 'warn' || it.cat === 'wxinfo' ? it.cat + (it.hz || '') : it.kind) + '|' + river;
  }
  if (it.cat === 'tsunami') return (it.demo || it.kind === '津波警報・注意報・予報') ? 'tsunami' : null;
  if (it.cat === 'volcano' && /噴火警報/.test(it.kind || '')) return 'volc|' + (it.lat == null ? it.title : it.lat + ',' + it.lon);
  if (it.cat === 'marine') return 'marine|' + it.place + '|' + it.kind;
  return null;
}

function snapshot(items, at) {   // items：期間内で、表示する種類に入るもの。返すのは、その時刻に出ていたものと、期間内のできごと
  const out = [], last = new Map();
  for (const it of items) {
    const k = stateKey(it);
    if (k == null) { if (it.sev >= ST.minSev) out.push(it); continue; }
    const o = last.get(k); if (!o || it.time > o.time || (it.time === o.time && it.sev > o.sev)) last.set(k, it);
  }
  for (const it of last.values()) {
    if (it.sev < ST.minSev) continue;   // 重要度の絞り込みは、最新の1件を決めたあとにかける（古い発表が残って見えないように）
    if (it.cat === 'tornado' && at - it.time > 3600000) continue;   // 竜巻注意情報の有効期間は発表から約1時間（気象庁）
    out.push(it);
  }
  return out.sort((a, b) => b.time - a.time || b.sev - a.sev);
}

  const DES = [1100, 4100, 11100, 12100, 14100, 14130, 14150, 15100, 22100, 22130, 23100, 26100, 27100, 27140, 28100, 33100, 34100, 40100, 40130, 43100];

  const cityOf = c => { const n = +c; for (const d of DES) if (n > d && n <= d + 29) return String(d).padStart(5, '0'); return String(n).padStart(5, '0'); };

  const tx = (el, tag) => { const x = el && el.getElementsByTagName(tag)[0]; return x ? x.textContent.trim() : ''; };

  function parseWarnXml(xml) {
    const d = new DOMParser().parseFromString(xml, 'application/xml'), out = {};
    for (const w of Array.from(d.getElementsByTagName('Warning'))) {
      const ty = w.getAttribute('type') || '', land = ty === '土砂災害警戒情報';
      if (!land && !(/市町村等）/.test(ty) && !/まとめた/.test(ty))) continue;
      for (const it of Array.from(w.getElementsByTagName('Item'))) {
        const code = tx(it.getElementsByTagName('Area')[0], 'Code'); if (!/^\d{7}$/.test(code)) continue;
        const k = cityOf(code.slice(0, 5));
        for (const kd of Array.from(it.children)) {
          if (kd.localName !== 'Kind') continue;
          const nm = tx(kd, 'Name'), st = tx(kd, 'Status'); if (!nm || /解除/.test(st) || /解除|なし/.test(nm)) continue;
          const lv = land ? (/警戒/.test(nm) ? 4 : 0) : /特別警報/.test(nm) ? 5 : /危険警報/.test(nm) ? 4 : /警報/.test(nm) ? 3 : /注意報/.test(nm) ? 2 : 0;
          if (!lv) continue;
          const o = out[k] || (out[k] = { lv: 0, kinds: [] }), label = land ? '土砂災害警戒情報' : nm;
          if (lv > o.lv) o.lv = lv; if (!o.kinds.includes(label)) o.kinds.push(label);
        }
      }
    }
    return out;
  }

  const isTelegram = it => it.past || it.type === 'atom' && it.region === 'jp' && it.pref != null && (it.cat === 'warn' || it.kind === '土砂災害警戒情報') && /^https:\/\/www\.data\.jma\.go\.jp\/developer\/xml\/data\/[\w.-]+\.xml$/.test(it.raw || '');

  function latestTelegrams(list) {   // 官署と種類ごとに、いちばん新しい電文
    const m = new Map();
    for (const it of list) { if (!isTelegram(it)) continue; const k = (it.past ? it.pref : it.place) + '|' + (it.cat === 'warn' ? 'warn' + (it.hz || '') : it.kind), o = m.get(k); if (!o || it.time > o.time) m.set(k, it); }
    return [...m.values()];
  }

const SITE_RULES_DIGEST = 'a69a20b31cedca89';

export { stateKey, snapshot, parseWarnXml, latestTelegrams, isTelegram, inPrefFill, cityOf, SITE_RULES_DIGEST };
