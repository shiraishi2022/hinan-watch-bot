// 海外の投稿：判断・英文・通しの動きを確かめる（にせの通信。実際には何も投稿しない）
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUs, parseWorld, parseKr, parseTw, parseUsgs, decideOverseas, commitOverseas, emptyOv, OV, flag, placeCountry } from '../src/overseas.mjs';
import { composeOverseas } from '../src/compose-en.mjs';
import { graphemes, client } from '../src/bluesky.mjs';
import { PROFILE } from '../src/profile.mjs';

const now = Date.parse('2026-12-27T03:00:00Z'), M = 60000, all = ['nws', 'swic', 'kma', 'ncdr', 'usgs', 'hans'];
const it = (c, h, sev, o) => ({ key: c + '|' + h, src: 'swic', c, h, label: h, sev, time: now, areas: [], org: 'X Met', via: true, ...o });
const based = () => ({ ...emptyOv(), base: Object.fromEntries(all.map(k => [k, 1])) });
const step = (ov, items, t, ok = all) => { const d = decideOverseas({ items, ok }, ov, { now: t }); for (const p of d.posts) commitOverseas(d.ov, p, t); return d; };

test('海外：はじめて読めた配信は、いま出ているものを投稿しない。そのあと新しく出たものだけを投稿する', () => {
  let d = step(null, [it('NO', 'wind', 4)], now); assert.equal(d.posts.length, 0);
  d = step(d.ov, [it('NO', 'wind', 4), it('SE', 'snow', 4)], now + 5 * M); assert.deepEqual(d.posts.map(p => p.items.map(i => i.key)), [['SE|snow']]);
  d = step(d.ov, [it('NO', 'wind', 4), it('SE', 'snow', 4)], now + 10 * M); assert.equal(d.posts.length, 0, '続いているものは投稿しない');
});
test('海外：危険度3は30分に1回まとめる。4以上はすぐ、国ごと。3未満は投稿しない', () => {
  let d = step(based(), [it('NO', 'wind', 3), it('IT', 'rain', 3), it('FR', 'fog', 2)], now); assert.equal(d.posts.length, 1); assert.equal(d.posts[0].type, 'digest'); assert.equal(d.posts[0].items.length, 2);
  const a = [it('NO', 'wind', 3), it('IT', 'rain', 3), it('GR', 'storm', 3), it('CO', 'fire', 4), it('CO', 'slide', 4)];
  d = step(d.ov, a, now + 10 * M); assert.deepEqual(d.posts.map(p => [p.type, p.items.length]), [['country', 2]]); assert.equal(d.waiting, 1);
  d = step(d.ov, a, now + 30 * M); assert.deepEqual(d.posts.map(p => p.items[0].key), ['GR|storm'], '待っていた分を投稿する');
});
test('海外：強まったら投稿、弱まって戻っても投稿しない。3時間以上消えてから出たら投稿する。読めなかった間は「終わった」としない', () => {
  let d = step(based(), [it('NO', 'wind', 3)], now); d = step(d.ov, [it('NO', 'wind', 4)], now + 5 * M); assert.equal(d.posts.length, 1); assert.equal(d.posts[0].items[0].up, true);
  d = step(d.ov, [it('NO', 'wind', 3)], now + 40 * M); d = step(d.ov, [it('NO', 'wind', 4)], now + 80 * M); assert.equal(d.posts.length, 0);
  let e = step(d.ov, [], now + 400 * M, ['nws']); e = step(e.ov, [it('NO', 'wind', 4)], now + 405 * M); assert.equal(e.posts.length, 0, '配信が止まっていただけ');
  e = step(d.ov, [], now + 400 * M); e = step(e.ov, [it('NO', 'wind', 4)], now + 405 * M); assert.equal(e.posts.length, 1);
});
test('海外：上限を超えた分は次に回し、重いものを先に出す', () => {
  const a = ['A1', 'A2', 'A3', 'A4', 'A5'].map((k, n) => it('NO', k, 4, { c: ['NO', 'SE', 'FI', 'DK', 'IS'][n], h: 'wind', key: k, sev: n === 4 ? 5 : 4 }));
  let d = decideOverseas({ items: a, ok: all }, based(), { now }); assert.equal(d.posts.length, OV.maxPerRun); assert.equal(d.posts[0].level, 5); assert.equal(d.held.length, 2);
  d = decideOverseas({ items: a, ok: all }, { ...based(), posts: Array(OV.maxPerDay).fill(now) }, { now }); assert.equal(d.posts.length, 0); assert.equal(d.held.length, 5);
});
test('海外：読み取り。海域だけ・注意報・期限切れは除き、カナダは原文のまま', () => {
  const f = (event, ugc, ends, severity = 'Severe') => ({ properties: { status: 'Actual', event, severity, sent: '2026-12-27T02:00:00Z', ends, geocode: { UGC: ugc } } });
  const u = parseUs({ features: [f('Flood Warning', ['NJC035', 'NYC001'], '2026-12-27T09:00:00Z'), f('Gale Warning', ['PZZ271'], '2026-12-27T09:00:00Z'), f('Wind Advisory', ['NJZ001'], '2026-12-27T09:00:00Z'), f('High Wind Warning', ['MTZ302'], '2026-12-27T02:30:00Z'), f('Tornado Warning', ['OKC001'], '2026-12-27T04:00:00Z', 'Extreme')] }, now);
  assert.deepEqual(u.map(i => [i.areas[0], i.label, i.sev]), [['New Jersey', 'Flood Warning', 3], ['New York', 'Flood Warning', 3], ['Oklahoma', 'Tornado Warning', 4]]);
  const w = parseWorld({ cover: { CA: ['Environment and Climate Change Canada'], JO: ['Jordan Met'] }, items: [{ c: 'CA', h: 'wind', s: 3, ev: ['wind — Orange Warning - Wind'], a: 'Banff', t: 1, e: now + 1 }, { c: 'JO', h: 'fog', s: 3, ev: ['ضباب'], a: 'المرتفعات', t: 1, e: 0 }, { c: 'JO', h: 'rain', s: 4, ev: [''], a: '', t: 1, e: now }] }, now);
  assert.deepEqual(w.map(i => [i.label, i.areas]), [['wind — Orange Warning - Wind', ['Banff']], ['Fog / dust', []]]);
  assert.equal(parseKr({ issued: 1, items: [{ ev: 'Heavy Snow Warning', areas: ['KR-46'] }] })[0].sev, 3);
  assert.equal(parseTw({ items: [{ id: 'x', ev: '強風', head: '陸上強風特報(橙色燈號)', color: '橙色', sev: 'Severe', org: '中央氣象署', areas: ['TW-CHA'], sent: 1, exp: now + 1 }] }, now)[0].sev, 3);
  const q = (id, mag, place, m) => ({ id, properties: { mag, place, time: now - m * M, title: 'M', tsunami: 1 }, geometry: { coordinates: [0, 0, 10] } });
  assert.deepEqual(parseUsgs({ features: [q('a', 7, 'Fiji', 9), q('b', 7, 'near Japan', 9), q('c', 7, 'Chile', 999)] }, now).map(i => [i.key, i.sev]), [['usgs:a', 3]]);
});
test('海外：英文はどれだけ多くても300文字以内。代替テキストに発表機関がすべて入る', () => {
  const long = [...Array(40)].map((_, n) => 'Some rather long district name number ' + n);
  for (const n of [1, 2, 5, 60]) for (const areas of [[], long]) {
    const codes = 'NO SE FI DK IS DE FR IT ES PT GR HR RO BG HU PL CZ SK AT CH BE NL LU IE GB EE LV LT UA MD TR IL JO SA AE OM QA KW BH IR IN PK LK BD NP MM TH VN LA KH MY SG ID PH AU NZ FJ SB VU TO'.split(' ').slice(0, n);
    const items = codes.map(c => it(c, 'wind', 3, { label: 'Snow / winter storm', areas, org: 'Met Office of ' + c }));
    const c = composeOverseas({ type: n === 1 ? 'country' : 'digest', slow: true, level: 3, items }, now); assert.ok(graphemes(c.short) <= 300, c.short); assert.ok(c.short.includes('https://saigai.hinan.org')); assert.ok(c.shortAlt.endsWith(c.id)); if (n <= 5) assert.ok(codes.every(k => c.shortAlt.includes('Met Office of ' + k)));
  }
});
test('プロフィール：文とリンクの題名だけを変え、写真などは残す。2回目は何もしない', async () => {
  const db = { 'app.bsky.actor.profile/self': { cid: 'p1', value: { displayName: 'ひなん', description: '日本語', avatar: 'A', pronouns: 'itself', links: [{ uri: 'at://d/app.bsky.actor.link/k', cid: 'l1' }] } }, 'app.bsky.actor.link/k': { cid: 'l1', value: { title: 'ひなん', url: 'https://saigai.hinan.org/' } } }; let puts = 0;
  const res = (s, j) => ({ ok: s < 300, status: s, text: async () => JSON.stringify(j) }), io = { now: () => now, fetch: async (url, init) => { const u = new URL(url), n = u.pathname.split('.').pop(); if (n === 'createSession') return res(200, { did: 'd', accessJwt: 'x' }); if (n === 'getRecord') { const r = db[u.searchParams.get('collection') + '/' + u.searchParams.get('rkey')]; return r ? res(200, r) : res(400, { error: 'RecordNotFound' }); } const b = JSON.parse(init.body), k = b.collection + '/' + b.rkey; assert.equal(b.swapRecord, db[k].cid); puts++; db[k] = { cid: 'new' + puts, value: b.record }; return res(200, { cid: db[k].cid }); } };
  const c = client(io, 'a', 'abcd-efgh-ijkl-mnop'); await c.login(); assert.equal(await c.setProfile('d', PROFILE), true); const v = db['app.bsky.actor.profile/self'].value;
  assert.equal(v.displayName, 'Hinan Watch'); assert.equal(v.avatar, 'A'); assert.equal(v.pronouns, 'itself'); assert.equal(v.links[0].cid, db['app.bsky.actor.link/k'].cid); assert.equal(db['app.bsky.actor.link/k'].value.title, 'Hinan Watch');
  assert.equal(await c.setProfile('d', PROFILE), false); assert.equal(puts, 2);
});
test('国旗：国のコードから作る。地震は国がはっきりしたときだけ付ける', () => {
  assert.equal(flag('CO'), '🇨🇴'); assert.equal(flag(''), '');
  assert.deepEqual(['5 km N of X, Fiji', '9 km W of Y, Alaska', '3 km S of Z, CA', 'south of the Fiji Islands', '2 km E of Q, Georgia', '1 km N of R, Philippines'].map(placeCountry), ['FJ', 'US', 'US', '', '', 'PH']);
});
