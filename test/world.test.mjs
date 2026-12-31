// 世界各国の警報の中継（src/world.mjs）。2026-12-27 の実際の配信の形をもとにした見本（通信はしない）
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, hazard, cc, run, ALL, SOURCES } from '../src/world.mjs';
const NOW = Date.parse('2026-12-27T02:50:00Z'), I = (src, event, s, o = {}) => ({ id: src + event + (o.areaDesc || ''), event, headline: event, sent: '2026-12-27 01:00:00', expires: '2026-12-27 12:00:00', areaDesc: 'X', mid: '1', s, capURL: src + '/2026/a.xml', ...o });
const J = items => ({ lastUpdated: '2026-12-27 02:32:13', items });
test('国×現象にまとめ、重いものの地域と原文を残す', () => {
  const r = build(J([I('de-dwd-en', 'fog', 1, { areaDesc: 'A' }), I('de-dwd-en', 'fog', 2, { areaDesc: 'B' }), I('de-dwd-en', 'gale-force gusts', 2), I('uk-metoffice-en', 'Flood Warning: Keswick', 1)]), NOW);
  assert.deepEqual(r.items.map(i => [i.id, i.s, i.n, i.a]), [['DE:fog', 2, 2, 'B'], ['DE:wind', 2, 1, 'X'], ['GB:flood', 1, 1, 'X']]);
});
test('直接読んでいる国・期限切れ・試験・取消を除く。期限のないものは24時間まで。url だけの項目も読む', () => {
  const r = build(J([I('us-noaa-nws-en', 'Wind', 2), I('kr-kma-weather-en', 'Wind', 2), I('fr-meteofrance-xx', 'wind', 2, { expires: '2026-12-27 02:00:00' }), I('gh-gmet-en', 'TEST wind', 2), I('cn-cma-xx', 'gale', 0, { expires: '', capURL: undefined, url: 'cn-cma-xx/a.xml' }), I('cn-cma-xx', 'frost', 2, { expires: '', sent: '2026-12-25 01:00:00' })]), NOW);
  assert.deepEqual(r.items.map(i => [i.id, i.s]), [['CN:wind', 1]]);
});
test('カナダはまとめず、原文を縮めない', () => { const a = 'Mont-Tremblant area; '.repeat(40).trim(), r = build(J([I('ca-msc-xx', 'wind', 2, { headline: 'wind warning in effect', areaDesc: a }), I('ca-msc-xx', 'wind', 3, { areaDesc: 'B' })]), NOW); assert.equal(r.items.length, 2); assert.equal(r.items[0].a, a); assert.equal(r.items[0].ev[0], 'wind — wind warning in effect'); });
test('現象の見分け', () => { for (const [e, h] of [['Viento', 'wind'], ['Tormentas', 'storm'], ['Lluvias', 'rain'], ['ضباب', 'fog'], ['Hujan Lebat dan Petir', 'storm'], ['Moderate avalanches warning', 'snowslide'], ['Aviso de nieblas de nivel amarillo', 'fog'], ['Pluie/période humide', 'rain'], ['forest fire', 'fire'], ['Moderate low-temperature warning', 'cold'], ['Altas Temperaturas', 'heat'], ['Moderate coastalevent warning', 'surge'], ['Aviso de costeros de nivel amarillo', 'surge'], ['Black ice', 'snow'], ['Aviso de Frente Frío ', 'cold'], ['Other dangers', 'other'], ['STRONG MONSOON SIGNAL', 'wind'], ['Meteorological risk of geological disaster', 'slide'], ['Aviso de temperaturas mínimas de nivel amarillo', 'cold']]) assert.equal(hazard(e, ''), h, e); assert.equal(cc('uk-bviddm-en'), 'VG'); });
test('間隔を守り、読めないときは前の内容と時刻を残す', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'w-')), src = { sources: Array.from({ length: 60 }, (_, i) => ({ source: { sourceId: String.fromCharCode(97 + (i / 26 | 0)) + String.fromCharCode(97 + i % 26) + '-x', byLanguage: [{ name: 'N: Met ' + i }], latlng: '1.23,4.56' } })) };
  let n = 0; const ok = async u => { if (/wmo\.int/.test(u)) n++; return { ok: true, json: async () => u === ALL ? J([I('de-dwd-en', 'fog', 1)]) : src }; }, ng = async () => ({ ok: false, status: 503 }), q = () => {};
  const a = await run({ dir, fetch: ok, now: NOW, log: q }); assert.equal(a.items.length, 1); assert.equal(a.cover.AA[0], 'Met 0'); assert.equal(n, 2);
  await run({ dir, fetch: ok, now: NOW + 3e5, log: q }); assert.equal(n, 2);
  const b = await run({ dir, fetch: ng, now: NOW + 36e5, log: q }); assert.equal(b.at, NOW); assert.equal(b.items.length, 1); assert.match(b.err, /503/);
  const c = await run({ dir, fetch: ok, now: NOW + 72e5, log: q }); assert.equal(c.err, undefined); assert.ok(SOURCES);
});
