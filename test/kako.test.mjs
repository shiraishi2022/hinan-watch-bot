// サイトの「過去の日時」の記録（src/kako.mjs）のテスト。気象庁の電文と同じ形の架空の電文を流し、1時間ごとに足した結果を確かめる
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run, parseBulletin, replay, summary, quakeOf, parseTsunamiAreas, endState, gitStore, LIMITS } from '../src/kako.mjs';

const DATA = 'https://www.data.jma.go.jp/developer/xml/data/', ms = s => Date.parse(s + '+09:00'), jstIso = t => new Date(t + 9 * 3600e3).toISOString().slice(0, 19) + '+09:00';
const nameOf = (t, type, off) => new Date(t).toISOString().slice(0, 19).replace(/\D/g, '') + '_0_' + type + '_' + off + '.xml';
/** areas：[[コード, 名前, [種類…], [解除した種類…]]…] */
const xmlOf = (t, areas, o = {}) => `<?xml version="1.0"?><Report xmlns="http://xml.kishou.go.jp/jmaxml1/"><Control><Title>x</Title><DateTime>${new Date(t).toISOString().slice(0, 19)}Z</DateTime><Status>${o.status || '通常'}</Status></Control><Head xmlns="http://xml.kishou.go.jp/jmaxml1/informationBasis1/"><ReportDateTime>${jstIso(t)}</ReportDateTime><InfoType>${o.info || '発表'}</InfoType></Head><Body xmlns="http://xml.kishou.go.jp/jmaxml1/body/meteorology1/"><Warning type="気象警報・注意報（府県予報区等）"><Item><Kind><Name>大雪警報</Name></Kind><Area><Name>県</Name><Code>150000</Code></Area></Item></Warning><Warning type="気象警報・注意報（市町村等）">`
  + areas.map(([c, n, ks, off]) => `<Item>${ks.map(k => `<Kind><Name>${k}</Name><Status>発表</Status><LastKind><Name>前の名前注意報</Name></LastKind></Kind>`).join('')}${(off || []).map(k => `<Kind><Name>${k}</Name><Status>解除</Status></Kind>`).join('')}${ks.length || off ? '' : '<Kind><Status>発表警報・注意報はなし</Status></Kind>'}<Area><Name>${n}</Name><Code>${c}</Code></Area></Item>`).join('') + '</Warning></Body></Report>';
const A = ['1510000', '新潟市'], B = ['1520200', '長岡市'];
const kinds0 = [['強風注意報', 2], ['波浪注意報', 2], ['雷注意報', 2], ['大雪注意報', 2], ['大雪警報', 3]];

function world() {
  const w = { now: ms('2026-12-25T00:03:00'), rows: [], bad: new Set(), quakes: [], calls: 0, files: new Map(), commits: 0 };
  w.files.set('index.json', JSON.stringify({ from_: '2020-11-27', kinds: kinds0, names: { 1510000: '新潟市' }, days: { '2026-12-24': [2, 0] } }));
  w.files.set('2026-12/2026-12-24.json', JSON.stringify({ d: '2026-12-24', b: [[[2], [1510000]]], c: [[600, [[[0, 2], [1510000]]]]] }));
  w.files.set('eq/index.json', JSON.stringify({ from_: '2020-11-18', to: '2026-12-24', q: [['20261203130150', '2026-12-03T13:01', '熊本県熊本地方', '4.5', '4', 141, 0]] }));
  w.add = (at, type, off, areas, o = {}) => { const t = ms(at), r = { t, vis: o.vis ? ms(o.vis) : t + 60000, url: DATA + nameOf(t, type, off), xml: xmlOf(t, areas, o) }; w.rows.push(r); return r; };
  const feed = l => '<feed>' + l.map(r => `<entry><title>x</title><id>${r.url}</id><updated>${jstIso(r.t)}</updated></entry>`).join('') + '</feed>', res = (ok, b) => ({ ok, status: ok ? 200 : 404, text: async () => b, json: async () => JSON.parse(b) });
  w.io = { now: () => w.now, fetch: async u => { w.calls++; const see = h => w.rows.filter(r => r.vis <= w.now && r.t > w.now - h * 3600e3);
    if (u.endsWith('/extra.xml')) return res(true, feed(see(4))); if (u.endsWith('/extra_l.xml')) return res(true, feed(see(168))); if (u.endsWith('list.json')) return res(true, JSON.stringify(w.quakes)); if (u.includes('/eqvol')) return res(true, feed(w.tsu || []));
    const r = w.rows.concat(w.tsu || []).find(x => x.url === u); return r && !w.bad.has(u) ? res(true, r.xml) : res(false, ''); } };
  w.store = { read: async p => w.files.get(p) ?? null, commit: async f => { w.commits++; for (const [k, v] of f) w.files.set(k, v); } };
  w.go = async () => { const r = await run(w.io, w.store, { log: () => {} }); return r; }; w.json = p => JSON.parse(w.files.get(p)); w.day = d => w.json('2026-12/' + d + '.json');
  w.until = async (to, step = 5) => { while (w.now < ms(to)) { w.now += step * 60000; await w.go(); } };
  w.at = (d, m) => { const j = w.day(d), k = w.json('index.json').kinds, st = endState({ b: j.b, c: j.c.filter(c => c[0] <= m) }); return Object.fromEntries([...st].map(([c, ks]) => [c, ks.map(i => k[i][0])])); };
  return w;
}

test('電文：市町村の欄だけを読み、解除・前の種類・訓練を除き、時刻は送信時刻をいちばん近い分に直す', () => {
  const t = ms('2026-12-25T01:23:40'), n = nameOf(t, 'VPWW60', '150000'), b = parseBulletin(xmlOf(t, [[...A, ['大雪警報'], ['大雪注意報']], [...B, []]]), n);
  assert.equal(b.t, ms('2026-12-25T01:24:00')); assert.deepEqual(b.areas, [['1510000', '新潟市', ['大雪警報']], ['1520200', '長岡市', []]]);
  assert.equal(parseBulletin(xmlOf(t, [[...A, ['大雪警報']]], { status: '訓練' }), n), null); assert.equal(parseBulletin(xmlOf(t, [[...A, ['大雪警報']]], { info: '取消' }), n), null);
});

test('種類別の電文を重ね、別の種類の状態は変えない。日が変わると次の日のファイルができ、前の日は閉じる', async () => {
  const w = world();
  w.add('2026-12-25T01:10:00', 'VPWW60', '150000', [[...A, ['大雪注意報']], [...B, ['大雪注意報']]]); w.add('2026-12-25T09:00:00', 'VPWW60', '150000', [[...A, ['大雪警報']], [...B, []]]); w.add('2026-12-25T15:00:00', 'VPWW61', '150000', [[...A, [], ['雷注意報']], [...B, []]]);
  await w.until('2026-12-25T23:20:00'); assert.equal(w.day('2026-12-25').u >= 23 * 60, true);
  assert.deepEqual(w.at('2026-12-25', 0), { 1510000: ['強風注意報', '雷注意報'] }); assert.deepEqual(w.at('2026-12-25', 70), { 1510000: ['強風注意報', '雷注意報', '大雪注意報'], 1520200: ['大雪注意報'] });
  assert.deepEqual(w.at('2026-12-25', 540), { 1510000: ['強風注意報', '雷注意報', '大雪警報'] }); assert.deepEqual(w.at('2026-12-25', 1439), { 1510000: ['強風注意報', '大雪警報'] });
  await w.until('2026-12-26T01:10:00');   // 何も発表がなくても、日は進む
  assert.equal('u' in w.day('2026-12-25'), false); assert.equal(w.day('2026-12-26').u, 63); assert.deepEqual(w.at('2026-12-26', 0), { 1510000: ['強風注意報', '大雪警報'] });
  const ix = w.json('index.json'); assert.deepEqual(ix.days['2026-12-25'], [3, 0]); assert.equal(ix.names[1520200], '長岡市'); assert.match(w.files.get('README.md'), /2020-11-27 から 2026-12-26 まで/);
});

test('1時間に1回だけ動く。同じ時間のうちは何も書かない', async () => {
  const w = world(); await w.go(); const n = w.commits; w.now += 5 * 60000; assert.deepEqual(await w.go(), { due: false }); assert.equal(w.commits, n); w.now += 60 * 60000; assert.equal((await w.go()).due, true);
});

test('遅れて届いた電文は、その時刻に差し込む（あとの状態も正しく直す）', async () => {
  const mk = late => { const w = world(); w.add('2026-12-25T01:10:00', 'VPWW60', '150000', [[...A, ['大雪注意報']]], late ? { vis: '2026-12-25T04:30:00' } : {}); w.add('2026-12-25T02:20:00', 'VPWW58', '150000', [[...A, []]]); w.add('2026-12-25T03:20:00', 'VPWW60', '150000', [[...A, ['大雪警報']]]); return w; };
  const a = mk(false), b = mk(true); await a.until('2026-12-25T06:10:00'); await b.until('2026-12-25T06:10:00'); assert.deepEqual(b.day('2026-12-25'), a.day('2026-12-25')); assert.equal(a.day('2026-12-25').c.length, 3);
});

test('読めない電文があっても先へ進み、読めた時点で差し込む。6回読めなければ飛ばす', async () => {
  const w = world(), r = w.add('2026-12-25T01:10:00', 'VPWW60', '150000', [[...A, ['大雪注意報']]]); w.add('2026-12-25T01:30:00', 'VPWW58', '150000', [[...A, []]]); w.bad.add(r.url);
  await w.until('2026-12-25T02:10:00'); assert.deepEqual(w.at('2026-12-25', 100), { 1510000: ['雷注意報'] }); assert.equal(Object.keys(w.json('meta.json').pend).length, 1);
  w.bad.clear(); await w.until('2026-12-25T02:15:00'); assert.deepEqual(w.at('2026-12-25', 100), { 1510000: ['雷注意報', '大雪注意報'] }); assert.equal(Object.keys(w.json('meta.json').pend).length, 0);
  const x = world(), q = x.add('2026-12-25T01:10:00', 'VPWW60', '150000', [[...A, ['大雪注意報']]]); x.bad.add(q.url); await x.until('2026-12-25T03:10:00'); assert.equal(x.json('meta.json').lost.length, 1); assert.equal(x.json('meta.json').more, false);
});

test('止まっていた数日分を、動き出したときに古い順に埋める（一度に読む数の上限をこえたら続きから）', async () => {
  const w = world(), all = []; for (let h = 1; h < 110; h++) all.push(w.add(jstIso(ms('2026-12-25T00:10:00') + h * 3600e3).slice(0, 19), 'VPWW60', '150000', [[...A, [h % 3 ? '大雪注意報' : '大雪警報']]]));
  const keep = LIMITS.perRun; LIMITS.perRun = 40; w.now = ms('2026-12-29T20:03:00');
  try { let r, n = 0; do { r = await w.go(); n++; w.now += 5 * 60000; } while (r.left && n < 9); assert.equal(n, 3); } finally { LIMITS.perRun = keep; }
  const ix = w.json('index.json'); assert.deepEqual(Object.keys(ix.days), ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29']); assert.deepEqual(ix.days['2026-12-27'], [3, 0]);
  assert.deepEqual(w.at('2026-12-28', 13 * 60 + 10), { 1510000: ['強風注意報', '雷注意報', (85 % 3 ? '大雪注意報' : '大雪警報')] });
});

test('はじめての種類と、危険度4以上の市区町村の数', () => {
  const ix = { kinds: structuredClone(kinds0), names: {} }, days = new Map([['2026-12-24', { d: '2026-12-24', b: [], c: [] }]]), t = ms('2026-12-25T05:00:00');
  replay(days, [{ t, sent: t, type: 'VPWW56', name: 'a', areas: [['0220100', '青森市', ['レベル４土砂災害危険警報']]] }], ix, ms('2026-12-25T00:00:00'), ms('2026-12-25T06:00:00'));
  assert.deepEqual(ix.kinds.at(-1), ['レベル４土砂災害危険警報', 4]); assert.deepEqual(summary(days.get('2026-12-25'), ix.kinds), [4, 1]); assert.equal(ix.names[220100], '青森市');
});

test('地震：震度4以上だけを足し、続報・震源要素の更新・未入電・津波を入れる。前からある分は変えない', async () => {
  const w = world(), id = '20261225101530', e = (ttl, ctt, o) => ({ ctt, eid: id, ttl, ift: '発表', at: '2026-12-25T10:15:00+09:00', anm: '日向灘', mag: '6.9', cod: '+31.8+131.9-30000/', maxi: '5+', int: [], ...o }), city = (c, m) => ({ code: c, maxi: m });
  w.quakes = [e('震源・震度情報', '20261225102500', { int: [{ code: '45', city: [city('4520100', '5+'), city('4520200', '!5-'), city('4520300', '4')] }] }), e('震源・震度情報', '20261225102000', { int: [{ code: '45', city: [city('4520100', '5-')] }] }), e('震度速報', '20261225101700', { cod: '' }), { ...e('震源・震度情報', '20261225110000', { maxi: '3', int: [{ code: '01', city: [city('0110100', '3')] }] }), eid: '20261225105900' }, { ...e('震源・震度情報', '20261203130500', { maxi: '4' }), eid: '20261203130150' }];
  const t = ms('2026-12-25T10:18:00'); w.tsu = [{ t, url: DATA + '20261225011800_0_VTSE41_010000.xml', xml: `<Report><Control><Status>通常</Status></Control><Head><InfoType>発表</InfoType><EventID>${id}</EventID></Head><Body><Tsunami><Forecast><Item><Area><Name>宮崎県</Name></Area><Category><Kind><Name>津波注意報</Name></Kind></Category></Item><Item><Area><Name>大分県豊後水道沿岸</Name></Area><Category><Kind><Name>津波予報（若干の海面変動）</Name></Kind></Category></Item></Forecast></Tsunami></Body></Report>` }];
  w.now = ms('2026-12-25T11:03:00'); await w.go(); const v = w.json('eq/' + id + '.json');
  assert.deepEqual(v, { id, t: '2026-12-25T10:15', n: '日向灘', m: '6.9', dp: 30, la: 31.8, lo: 131.9, x: '5+', i: { 4: [4520300], '5+': [4520100] }, u: [4520200], w: { 1: ['宮崎県'] } });
  const q = w.json('eq/index.json'); assert.equal(q.to, '2026-12-25'); assert.deepEqual(q.q.at(-1), [id, '2026-12-25T10:15', '日向灘', '6.9', '5+', 3, 1]); assert.equal(q.q.length, 2);
  w.quakes.push(e('顕著な地震の震源要素更新のお知らせ', '20261225130000', { maxi: '', mag: '7.0', cod: '+3147.3+13154.2-36000/' })); w.now = ms('2026-12-25T13:03:00'); await w.go(); const u = w.json('eq/' + id + '.json'); assert.deepEqual([u.m, u.la, u.lo, u.dp, u.w], ['7.0', 31.8, 131.9, 36, { 1: ['宮崎県'] }]);
  assert.equal(quakeOf(w.quakes, '20261225999999'), null); assert.deepEqual(parseTsunamiAreas(w.tsu[0].xml).areas, [['宮崎県', 1]]);
});

test('kako ブランチに、取り出さずに足す（ほかのファイルは残る。先に書かれていたら足さない）', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'kako-test-')), g = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  try {
    g(dir, 'init', '-q', '--bare', 'up.git'); g(dir + '/up.git', 'config', 'uploadpack.allowFilter', 'true'); g(dir, 'init', '-q', '-b', 'kako', 'a'); const a = dir + '/a', w = world();
    const { mkdir, writeFile } = await import('node:fs/promises'); await mkdir(a + '/2026-12'); await mkdir(a + '/eq'); for (const [p, s] of w.files) await writeFile(a + '/' + p, s); await writeFile(a + '/keep.txt', 'そのまま');
    g(a, 'add', '-A'); g(a, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'x'); g(a, 'push', '-q', 'file://' + dir + '/up.git', 'kako'); g(dir, 'clone', '-q', '--depth', '1', '-b', 'kako', 'file://' + dir + '/up.git', 'b');
    const b = dir + '/b'; w.add('2026-12-25T01:10:00', 'VPWW60', '150000', [[...A, ['大雪注意報']]]); w.now = ms('2026-12-25T02:03:00');
    const s1 = await gitStore({ cwd: b }), s2 = await gitStore({ cwd: b }), r = await run(w.io, s1, { log: () => {}, adir: b + '/archive-new' }); assert.equal(r.read, 1);
    assert.equal(g(dir + '/up.git', 'show', 'kako:keep.txt'), 'そのまま'); assert.equal(JSON.parse(g(dir + '/up.git', 'show', 'kako:2026-12/2026-12-25.json')).c.length, 1); assert.equal((await readdir(b + '/archive-new/warn/2026-12-25')).length, 1);
    w.now += 3600e3; await assert.rejects(run(w.io, s2, { log: () => {} }));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
