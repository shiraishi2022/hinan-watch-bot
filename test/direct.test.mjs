// ブラジル・南アフリカを直接読む部品（src/direct.mjs）。2026-12-31 の実際の配信の形をもとにした見本で確かめる（通信はしない）
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { direct, trim, brStates, zaState, INMET, SAWS, HOLD, COVER } from '../src/direct.mjs';
import { run, hazard, join, ALL, SOURCES } from '../src/world.mjs';
import { parseWorld } from '../src/overseas.mjs';

const NOW = Date.parse('2026-12-31T06:00:00Z'), quiet = () => {}, tmp = () => mkdtemp(path.join(tmpdir(), 'direct-'));
const cap = o => `<?xml version="1.0"?><alert xmlns="urn:oasis:names:tc:emergency:cap:1.2"><identifier>${o.id}</identifier><sent>${o.sent}</sent><status>Actual</status><msgType>${o.type || 'Alert'}</msgType>${o.ref ? `<references>info.aviso@inmet.gov.br,${o.ref},x</references>` : ''}<info><event>${o.ev}</event><severity>${o.s || 'Moderate'}</severity><expires>${o.exp}</expires><parameter><valueName>ColorRisk</valueName><value>#F80703</value></parameter>${o.st ? `<parameter><valueName>Estados</valueName><value>${o.st}</value></parameter>` : ''}${(o.area || []).map(a => `<area><areaDesc>${a}</areaDesc><polygon>1,2 3,4</polygon></area>`).join('')}</info></alert>`;
const brRss = l => `<?xml version="1.0"?><rss version="2.0"><channel><copyright>public domain</copyright>${l.map(([i, fim]) => `<item><link>${INMET}/${i}</link><description><![CDATA[<table><tr><th align="left">Status</th><td>Alert</td></tr><tr><th align="left">Fim</th><td>${fim}:00.0</td></tr></table>]]></description></item>`).join('')}</channel></rss>`;
const ZU = 'http://www.weathersa.co.za/Documents/Warnings/', zaRss = l => `<?xml version="1.0"?><rss version="2.0"><channel><copyright>Public Domain</copyright>${l.map(([f, d, t]) => `<item><link>${ZU}${f}</link><title> ${t}</title><pubDate>${d}</pubDate></item>`).join('')}</channel></rss>`;
const net = map => { const n = [], f = async u => { n.push(u); const v = map[u]; return v == null ? { ok: false, status: 404 } : { ok: true, status: 200, text: async () => v, json: async () => JSON.parse(v) }; }; f.calls = n; return f; };
const Z = f => ZU.replace('http:', 'https:') + f, ID = 'a2d4b23b23e775cae5ec19964342b875';
const B1 = cap({ id: 'u.1', sent: '2026-12-30T10:00:00-03:00', ev: 'Onda de Calor', s: 'Extreme', exp: '2027-01-02T23:59:00-03:00', st: 'Goiás, Distrito Federal', area: ['Aviso para as áreas: Centro Goiano, Distrito Federal'] });
const B2 = cap({ id: 'u.2', sent: '2026-12-30T00:00:00-03:00', type: 'Cancel', ref: 'u.0', ev: 'Tempestade', exp: '2027-01-01T23:59:00-03:00', st: 'Bahia' });
const B3 = cap({ id: 'u.3', sent: '2026-12-29T00:00:00-03:00', type: 'Update', ref: 'u.x', ev: 'Vendaval', s: 'Severe', exp: '2027-01-01T10:00:00-03:00', st: 'Paraná, Lugar Novo', area: ['Aviso para as Áreas: Oeste Paranaense'] });
const world = () => ({ [INMET]: brRss([[103, '2027-01-01 10:00'], [102, '2027-01-01 23:59'], [101, '2027-01-02 23:59'], [100, '2026-12-30 23:59']]), [INMET + '/101']: B1, [INMET + '/102']: B2, [INMET + '/103']: B3,
  [SAWS]: zaRss([['GP_CAP_SevereThunderstorms_2.xml', 'Thu, 31 Dec 2026 06:00:00 +0200', 'Severe Thunderstorms'], ['GP_CAP_SevereThunderstorms_1.xml', 'Wed, 30 Dec 2026 06:00:00 +0200', 'Severe Thunderstorms'], ['EC_CAP_DamagingWinds_1.xml', 'Thu, 31 Dec 2026 05:00:00 +0200', 'Damaging Winds'], ['WC_CAP_DisruptiveRain_1.xml', 'Mon, 01 Jun 2026 05:00:00 +0200', 'Disruptive Rain']]),
  [Z('GP_CAP_SevereThunderstorms_1.xml')]: cap({ id: ID + '2026.12.30.06.00.00', type: 'Update', sent: '2026-12-30T06:00:00+02:00', ev: 'Severe Thunderstorms', s: 'Severe', exp: '2027-01-01T10:00:00+02:00', area: ['Musina'] }),
  [Z('GP_CAP_SevereThunderstorms_2.xml')]: cap({ id: ID + '2026.12.31.06.00.00', type: 'Update', sent: '2026-12-31T06:00:00+02:00', ev: 'Severe Thunderstorms', s: 'Minor', exp: '2026-12-31T23:59:59+02:00', area: ['City of Tshwane / Pretoria', 'Lekwa / Standerton', 'Thabazimbi'] }) });

test('直接：ブラジルは、取り消しの電文を警報にせず、州の色と言葉をそろえる', async () => {
  const dir = await tmp(), f = net(world()), { BR } = await direct({ dir, fetch: f, now: NOW, log: quiet, hazard }); assert.equal(BR.ok, true);
  const by = Object.fromEntries(BR.items.map(i => [i.id, i])); assert.deepEqual(Object.keys(by).sort(), ['BR:heat', 'BR:wind']);
  assert.deepEqual([by['BR:heat'].s, by['BR:heat'].r, by['BR:heat'].u, by['BR:heat'].a, by['BR:heat'].t], [4, { 'BR-GO': 4, 'BR-DF': 4 }, 0, 'Centro Goiano / Distrito Federal', Date.parse('2026-12-30T10:00:00-03:00')]);
  assert.deepEqual([by['BR:wind'].r, by['BR:wind'].u], [{ 'BR-PR': 3 }, 3], '分からない州があれば、国全体の色も残す');
  assert.ok(!f.calls.includes(INMET + '/100'), '期限の過ぎたものは読まない'); assert.ok(!(await readFile(dir + '/direct.json', 'utf8')).includes('3,4'), '多角形は控えない');
});
test('直接：電文は1度だけ読み、一覧から消えたものは終わりにする', async () => {
  const dir = await tmp(), w = world(); await direct({ dir, fetch: net(w), now: NOW, log: quiet, hazard });
  const f = net({ ...w, [INMET]: brRss([[104, '2027-01-02 23:59'], [102, '2027-01-01 23:59'], [100, '2026-12-30 23:59']]), [INMET + '/104']: cap({ id: 'u.4', sent: '2026-12-30T00:00:00-03:00', type: 'Update', ref: 'u.1', ev: 'Onda de Calor', exp: '2027-01-02T23:59:00-03:00', st: 'Goiás', area: ['Aviso para as Áreas: Centro Goiano'] }) });
  const { BR } = await direct({ dir, fetch: f, now: NOW + 6e5, log: quiet, hazard }); assert.deepEqual(BR.items.map(i => [i.id, i.s, i.t]), [['BR:heat', 2, NOW + 6e5]], '更新の時刻は、見つけた時刻');
  assert.deepEqual(f.calls.filter(u => u.startsWith(INMET)), [INMET, INMET + '/104']);
});
test('直接：南アフリカは、同じ警報の続きを入れ替え、市町村から州を決める', async () => {
  const { ZA } = await direct({ dir: await tmp(), fetch: net(world()), now: NOW, log: quiet, hazard }), by = Object.fromEntries(ZA.items.map(i => [i.id, i]));
  assert.deepEqual([by['ZA:storm'].s, by['ZA:storm'].r, by['ZA:storm'].u, by['ZA:storm'].n], [1, { 'ZA-GT': 1, 'ZA-MP': 1, 'ZA-LP': 1 }, 0, 1]);
  assert.deepEqual([by['ZA:wind'].ev, by['ZA:wind'].s, by['ZA:wind'].r, by['ZA:wind'].e], [['Damaging Winds (details not available)'], 1, { 'ZA-EC': 1 }, 0], '電文が消えていても、出ていることは示す');
  assert.equal(ZA.items.length, 2); assert.equal(zaState('Emalahleni / Emalahleni/Witbank', 'GP'), 'ZA-MP'); assert.equal(zaState('Emalahleni', 'EC'), 'ZA-EC'); assert.equal(zaState('M_Nama Khoi', 'WC'), 'ZA-NC'); assert.equal(zaState('Somewhere', 'GP'), null);
});
test('直接：読めないときは60分まで前の控えから出し、それを過ぎたら「対応なし」に戻す', async () => {
  const dir = await tmp(); await direct({ dir, fetch: net(world()), now: NOW, log: quiet, hazard });
  const a = await direct({ dir, fetch: net({}), now: NOW + 30 * 6e4, log: quiet, hazard }); assert.equal(a.BR.ok, true); assert.equal(a.BR.items.length, 2);
  const b = await direct({ dir, fetch: net({}), now: NOW + HOLD + 6e4, log: quiet, hazard }); assert.deepEqual(b.BR, { ok: false, items: [] });
  const o = join({ items: [{ id: 'FR:rain', c: 'FR' }], cover: { FR: ['x'], BR: ['y'], ZA: ['z'] } }, b); assert.deepEqual(Object.keys(o.cover), ['FR']); assert.equal(o.items.length, 1);
  assert.deepEqual(Object.keys(join({ items: [], cover: {} }, a).cover).sort(), ['BR', 'ZA']);
});
test('直接：形が変わったら、読めなかったことにする', async () => {
  assert.throws(() => trim('<html>Just a moment...</html>')); assert.deepEqual(brStates(''), { c: [], rest: true });
  const r = await direct({ dir: await tmp(), fetch: net({ [INMET]: '<html></html>', [SAWS]: '<rss></rss>' }), now: NOW, log: quiet, hazard }); assert.equal(r.BR.ok, false); assert.equal(r.ZA.ok, false);
});
test('世界の中継に2か国が入り、投稿の材料にはしない', async () => {
  const src = Array.from({ length: 60 }, (_, i) => ({ source: { sourceId: String.fromCharCode(97 + i % 26) + String.fromCharCode(97 + (i / 26 | 0)) + '-x-en', byLanguage: [{ name: 'N' }], latlng: '1,2' } }));
  const w = { ...world(), [SOURCES]: JSON.stringify({ sources: src }), [ALL]: JSON.stringify({ lastUpdated: '2026-12-31 05:55:00', items: [{ id: '1', capURL: 'fr-meteofrance-fr/x', sent: '2026-12-31 05:00:00', expires: '2026-12-31 20:00:00', s: 3, event: 'Rain warning', headline: '', areaDesc: 'Var' }] }) };
  const o = await run({ dir: await tmp(), fetch: net(w), now: NOW, log: quiet }); assert.deepEqual([...new Set(o.items.map(i => i.c))].sort(), ['BR', 'FR', 'ZA']); assert.deepEqual(o.cover.BR, COVER.BR); assert.equal(o.err, undefined);
  assert.deepEqual([...new Set(parseWorld(o, NOW).map(i => i.c))], ['FR']);
});
