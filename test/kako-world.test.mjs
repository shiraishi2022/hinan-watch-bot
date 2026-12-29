import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { run, observe, stateAt, history } from '../src/kako-world.mjs';
import { gitStore } from '../src/kako.mjs';
import { group, sev, run as runUs, NWS } from '../src/us.mjs';

const ms = s => Date.parse(s + '+09:00'), cap = (at, items, o) => ['world.json', { v: 1, at: ms(at), upd: ms(at) - 6e4, items, cover: { FR: ['Météo-France', 46, 2] }, ...o }], fr = (s, o) => ({ id: 'FR:rain', c: 'FR', h: 'rain', s, n: 1, ev: ['Rain'], a: 'Nord', t: 1, e: 2, src: 'fr-meteofrance-fr', r: { 'FR-59': s }, u: 0, ...o });
function mem() { const files = new Map(); return { files, n: 0, read: async p => files.get(p) || null, async commit(f) { for (const [p, s] of f) files.set(p, s); this.n++; }, day: d => JSON.parse(files.get(d.slice(0, 7) + '/' + d + '.json')), ix: () => JSON.parse(files.get('index.json')) }; }
const src = l => async function* () { yield* l; }, on = (day, m) => [...stateAt(day, m)].map(i => day.x[i][0] + ':' + day.x[i][1] + '=' + (day.x[i][2].s || '')).sort(), quiet = { log: () => {} };

test('海外の記録：変化だけを残し、その時刻の状態に戻せる。日をまたいで続く', async () => {
  const st = mem(), L = [cap('2026-12-29T23:40:00', [fr(2)]), cap('2026-12-29T23:50:00', [fr(2)]), cap('2026-12-30T00:01:00', [fr(3)]), cap('2026-12-30T00:11:00', [])];
  assert.deepEqual((await run(ms('2026-12-30T00:13:00'), st, src(L), quiet)).days, ['2026-12-29', '2026-12-30']);
  const a = st.day('2026-12-29'), b = st.day('2026-12-30'); assert.deepEqual(on(a, 1419), []); assert.deepEqual(on(a, 1420), ['cap:FR:rain=2']); assert.equal(a.c.length, 1); assert.deepEqual(a.ok, { cap: [[1420, 1439]] });
  assert.deepEqual(on(b, 0), ['cap:FR:rain=2']); assert.deepEqual(on(b, 1), ['cap:FR:rain=3']); assert.deepEqual(on(b, 11), []); assert.deepEqual(b.ok, { cap: [[0, 11]] }); assert.equal(st.ix().cover.FR[0], 'Météo-France'); assert.equal('src' in a.x[0][2], false); assert.deepEqual(a.x[0][2].r, { 'FR-59': 2 });
});
test('海外の記録：1時間に1回だけ書く。続きから足しても、まとめて足しても同じになる', async () => {
  const L = []; for (let i = 0; i < 40; i++) L.push(cap(new Date(ms('2026-12-29T20:00:00') + i * 6e5 + 9 * 36e5).toISOString().slice(0, 19), i % 7 ? [fr(1 + (i % 4)), fr(2, { id: 'FR:wind', h: 'wind' })] : []));
  const a = mem(), b = mem(); await run(ms('2026-12-30T03:03:00'), a, src(L), quiet); for (let h = 0; h < 8; h++) { const now = ms('2026-12-29T20:03:00') + h * 36e5; await run(now, b, src(L), quiet); assert.deepEqual(await run(now + 6e5, b, src(L), quiet), { due: false }); }
  for (const d of ['2026-12-29', '2026-12-30']) assert.deepEqual(b.day(d), a.day(d)); assert.equal(b.n, 8);
});
test('海外の記録：読めなかった時間は「警報なし」ではなく「記録なし」になる', async () => {
  const st = mem(); await run(ms('2026-12-30T09:00:00'), st, src([cap('2026-12-30T01:00:00', [fr(2)]), cap('2026-12-30T01:10:00', [], { err: 'HTTP 500' }), cap('2026-12-30T01:20:00', [], { upd: ms('2026-12-29T20:00:00') }), cap('2026-12-30T05:00:00', [])]), quiet);
  const d = st.day('2026-12-30'); assert.deepEqual(d.ok.cap, [[60, 60], [300, 300]]); assert.deepEqual(on(d, 200), ['cap:FR:rain=2']);
});
test('海外の記録：台湾・韓国・米国の形。1件ごとのリンクは残さず、カナダは原文のまま', () => {
  const o = observe('asia.json', { kr: { at: 5, items: [{ ev: 'Cold Wave Warning', areas: ['KR-41'], text: 'x', since: 1 }] }, tw: { at: 6, items: [{ id: 'a', url: 'https://alerts.ncdr.nat.gov.tw/x.cap', ev: '降雨', areas: [] }] } });
  assert.deepEqual(o.kr.items[0][0], 'Cold Wave Warning|KR-41'); assert.deepEqual(o.tw.items, [['a', { id: 'a', ev: '降雨', areas: [] }]]); assert.deepEqual(observe('asia.json', { kr: { at: 5, err: 'x', items: [] } }), {});
  const ca = { id: 'CA:1', c: 'CA', ev: ['wind — wind warning in effect'], a: 'Québec area; Lévis area' }, w = observe('world.json', { at: 9, upd: 8, items: [{ ...ca, src: 'ca-msc-xx' }], cover: {} }); assert.deepEqual(w.cap.items[0][1], ca);
  const two = observe('world.json', { at: 9, upd: 8, items: [{ ...ca, a: 'A' }, { ...ca, a: 'B' }, { ...ca, id: 'CA:2' }], cover: {} }).cap.items; assert.deepEqual(two.map(i => [i[0], i[1].a]), [['CA:1', 'A'], ['CA:1#2', 'B'], ['CA:2', ca.a]]);
  assert.deepEqual(observe('us.json', { at: 7, items: [{ st: 'US-CA', ev: 'Flood Watch' }], volc: [{ vnum: '1' }] }).us.items.map(i => i[0]), ['US-CA|Flood Watch', 'v1']);
});
test('海外の記録：data ブランチの履歴から埋め、kako-world ブランチがなければ作る', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'kw-test-')), g = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' } }).toString().trim();
  try {
    g(dir, 'init', '-q', '--bare', 'up.git'); g(dir + '/up.git', 'config', 'uploadpack.allowFilter', 'true'); g(dir, 'init', '-q', '-b', 'data', 'a'); const a = dir + '/a', t = Date.now(), J = x => new Date(x + 9 * 36e5).toISOString().slice(0, 19);
    for (let i = 5; i >= 0; i--) { await writeFile(a + '/world.json', JSON.stringify(cap(J(t - i * 6e5), i % 2 ? [fr(2)] : [])[1])); g(a, 'add', '-A'); g(a, 'commit', '-qm', 'x'); }
    g(a, 'push', '-q', 'file://' + dir + '/up.git', 'data'); g(dir, 'clone', '-q', '--depth', '1', '-b', 'data', 'file://' + dir + '/up.git', 'b'); const b = dir + '/b', op = { cwd: b, branch: 'kako-world', create: true };
    const r = await run(t + 1000, await gitStore(op), history({ cwd: b, now: t }), quiet); assert.equal(r.n, 6); const ix = JSON.parse(g(dir + '/up.git', 'show', 'kako-world:index.json')); assert.equal(ix.upd, Math.floor((t + 9 * 36e5) / 1000) * 1000 - 9 * 36e5); assert.match(g(dir + '/up.git', 'show', 'kako-world:README.md'), /いま出ている警報ではありません/);
    assert.equal((await run(t + 36e5, await gitStore(op), history({ cwd: b, now: t }), quiet)).n, 0); assert.equal(g(dir + '/up.git', 'rev-list', '--count', 'kako-world'), '1');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

const F = (event, ugc, o = {}) => ({ properties: { status: 'Actual', event, geocode: { UGC: ugc }, sent: '2026-12-30T00:00:00Z', expires: '2026-12-31T00:00:00Z', areaDesc: 'Napa, CA; Reno, NV', ...o } });
test('米国：州×種類にまとめる（海域だけ・取り消し・期限切れは入れない）', async () => {
  const now = Date.parse('2026-12-30T06:00:00Z'), g = group({ features: [F('Flood Watch', ['CAZ001', 'NVZ002']), F('Flood Watch', ['CAZ003'], { areaDesc: 'Sonoma, CA' }), F('Gale Warning', ['PZZ100']), F('Tornado Warning', ['CAC001'], { messageType: 'Cancel' }), F('Wind Advisory', ['CAZ001'], { expires: '2026-12-30T05:00:00Z' })] }, now);
  assert.deepEqual(g.map(x => [x.st, x.ev, x.n, x.s, x.a]), [['US-CA', 'Flood Watch', 2, 2, 'Napa, CA / Sonoma, CA'], ['US-NV', 'Flood Watch', 1, 2, 'Reno, NV']]);
  assert.deepEqual([sev({ event: 'Tornado Warning' }), sev({ event: 'Hurricane Watch' }), sev({ event: 'Special Weather Statement' }), sev({ event: 'Flash Flood Warning', parameters: { flashFloodDamageThreat: ['CATASTROPHIC'] } })], [4, 3, 1, 5]);
  const dir = await mkdtemp(path.join(tmpdir(), 'us-test-')); try {
    let bad = false; const f = async u => bad ? { ok: false, status: 503 } : { ok: true, json: async () => u === NWS ? { features: [F('Flood Watch', ['CAZ001'])] } : [{ vnum: 332010, volcano_name: 'Kilauea', alert_level: 'WATCH', color_code: 'ORANGE', sent_unixtime: 1, obs_abbr: 'hvo', obs_fullname: 'HVO', x: 1 }] };
    const a = await runUs({ dir, fetch: f, now, ...quiet }); assert.equal(a.items.length, 1); assert.equal(a.volc[0].volcano_name, 'Kilauea'); bad = true; assert.equal((await runUs({ dir, fetch: f, now: now + 6e4, ...quiet })).err, undefined);
    const b = await runUs({ dir, fetch: f, now: now + 6e5, ...quiet }); assert.equal(b.at, now); assert.match(b.err, /503/); assert.deepEqual(observe('us.json', JSON.parse(await readFile(path.join(dir, 'us.json'), 'utf8'))), {});
  } finally { await rm(dir, { recursive: true, force: true }); }
});
