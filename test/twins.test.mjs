// 2026年12月20日 15時台に、沖縄本島地方の波浪警報が3回投稿された件の再発防止。
// 原因：同じ電文の別の形式（気象特別警報・警報・注意報／気象警報・注意報（Ｈ２７））が、フィードの並びや入れ替わりで別々の回に見え、
//   ① 古い発表（前夜の大雨警報）が「新しい項目」として状況を巻き戻し、② 古い注意報が地域全体の「解除」とみなされ、③ 最新の警報が「新たに発表」になった。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decide, emptyState, policy } from '../src/decide.mjs';
import { Core } from '../src/site-core.mjs';

const E = JSON.parse(readFileSync(new URL('./fixtures/okinawa-2026-12-20.json', import.meta.url), 'utf8'));   // 実際の電文（沖縄気象台、2026-12-20）
const head = '<?xml version="1.0" encoding="utf-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom" lang="ja">\n  <title>高頻度（随時）</title>\n';
const parse = keys => Core.parseAtom(head + keys.map(k => E[k]).join('\n') + '\n</feed>');
const T = s => Date.parse('2026-12-20T' + s + 'Z');
const base = { type: 'atom', lang: 'ja', cat: 'warn', region: 'jp', head: '沖縄本島地方気象警報・注意報', pref: 47, place: '沖縄気象台', url: 'u', source: 'jma', kind: '気象警報・注意報' };
const mk = (id, iso, sev, fx, text) => ({ ...base, id, time: Date.parse(iso), sev, fx, text, dupKey: '沖縄気象台|' + text });

function run(items, state, now) { return decide(items, state, { now }); }

test('同じ電文が別の形式であとから見えても、同じ地域の警報をもう一度投稿しない', () => {
  // 1回目（15:09）：波浪警報の発表（気象特別警報・警報・注意報の形式だけが見えている）
  let st = emptyState(T('05:00:00'));
  let r = run(parse(['53a']), st, T('06:08:45'));
  assert.deepEqual(r.cands.map(c => c.why), ['onset']);
  st = r.state; for (const c of r.cands) { st.seen[c.item.id] = { t: c.item.time, d: 'posted', k: undefined }; st.ep[c.key] = c.ep; }
  // 2回目（15:13）：続報（同じ形式）
  r = run(parse(['53b', '53a']), st, T('06:13:41')); assert.equal(r.cands.length, 0); st = r.state;
  // 3回目（15:19）：もう一方の形式（Ｈ２７）が先に並ぶ。前夜の大雨警報と、そのあとの注意報も、別の形式で初めて見える
  const old = [mk('jma:old-rain', '2026-12-19T21:21:40Z', 3, { rain: 3 }, '本島中南部、本島北部では、低い土地の浸水に警戒してください。'),
               mk('jma:old-adv', '2026-12-19T22:40:24Z', 2, { rain: 2, wave: 2 }, '本島中南部、本島北部では、土砂災害に注意してください。')];
  r = run([...parse(['54b', '53b', '54a', '53a']), ...old], st, T('06:18:45'));
  assert.equal(r.cands.length, 0, '3回目で投稿してしまう');
  assert.ok(r.state.ep['warn|沖縄本島地方'], '状況の記録が消えている');
  assert.equal(r.state.ep['warn|沖縄本島地方'].lastAt, T('06:11:54'), '状況が古い発表に巻き戻っている');
  st = r.state;
  // 4回目（15:24）：古い方の発表の別の形式が残っていても、投稿しない
  r = run(parse(['54b', '53b', '54a', '53a']), st, T('06:23:45'));
  assert.equal(r.cands.length, 0, '4回目で投稿してしまう');
});

test('別の形式の同じ電文は、記録に残した印で「判断済み」とみなす', () => {
  let st = emptyState(T('05:00:00'));
  let r = run(parse(['53a']), st, T('06:08:45'));
  assert.equal(r.cands.length, 1);
  // 投稿できたものとして記録（本番の commit と同じ形）
  const { commit } = awaitImport();
  st = commit(r.state, r.cands[0], T('06:09:00'), { media: 'm' });
  assert.ok(st.seen['jma:8lnd91'].k, '印が記録されていない');
  r = run(parse(['54a']), st, T('06:13:45'));   // 別の形式だけが見える
  assert.equal(r.cands.length, 0); assert.equal(r.notes.length, 0, '判断済みのはずの電文を、もう一度判断している');
});

test('現象ごとの新しい形式（Ｒ０６）の電文は使わない（単独で来ても、地域名がおかしくならず、解除とみなさない）', () => {
  const r06 = parse(['r59', 'r58']);
  assert.equal(r06.length, 2, 'Ｒ０６の電文が読めていない（試験の前提が崩れている）');
  for (const it of r06) assert.equal(policy(it), null);
  let st = emptyState(T('05:00:00'));
  let r = run(parse(['53a']), st, T('06:08:45'));
  st = r.state; for (const c of r.cands) st.ep[c.key] = c.ep;
  r = run([...r06, mk('jma:x', '2026-12-20T06:30:00Z', 2, { wind: 2 }, 'x')].filter(i => i.id !== 'jma:x'), st, T('06:31:00'));
  assert.equal(r.cands.length, 0); assert.ok(r.state.ep['warn|沖縄本島地方'], 'Ｒ０６の注意報で、地域の警報が解除扱いになった');
});

import * as D from '../src/decide.mjs';
function awaitImport() { return D; }
