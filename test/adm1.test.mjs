// 地域名 → 州・県（src/adm1.mjs）。文は 2026-12-27〜30 に実際に配信されたもの
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from '../src/adm1.mjs';
import { build } from '../src/world.mjs';
const D = JSON.parse(readFileSync(new URL('../src/adm1.json', import.meta.url), 'utf8'));
const eq = (cc, a, c, rest = false, id = '') => { const r = resolve(cc, a, id); assert.deepEqual([r.c.slice().sort(), r.rest], [c.slice().sort(), rest], cc + ' ' + a); for (const k of r.c) assert.ok(D[cc].n[k.slice(3)], '名前の表にないコード ' + k); };
test('そのままの名前、つづりの違い、方角つき', () => {
  eq('ID', 'Jawa Barat', ['ID-JB']); eq('BY', 'Gomel Region', ['BY-HO']); eq('RU', 'South of Amur Region', ['RU-AMU']); eq('RU', 'Arctic coast of Sakha Republic', ['RU-SA']); eq('RU', 'Sochi', ['RU-KDA']); eq('UZ', 'Samarkand Region (foothill and mountainous regions)', ['UZ-SA']); eq('IS', 'Westfjords', Object.keys(D.IS.n).filter(k => D.IS.n[k].includes('Vestfirðir')).map(k => 'IS-' + k));
});
test('同じ名前の州と市・地区を取り違えない', () => {
  eq('RU', 'Moscow Region', ['RU-MOW']); eq('RU', 'Moscow', ['RU-MOS']); eq('RU', 'Altai Krai', ['RU-ALT']); eq('RU', 'Altai Republic', ['RU-AL']); eq('BY', 'Minsk Region', ['BY-MI']); eq('UZ', 'Tashkent Region', ['UZ-TO']); eq('AR', 'BUENOS AIRES: BALCARCE - GRAL ALVARADO.', ['AR-B']);
  eq('KZ', 'Zhambyl district (Almaty Region)', ['KZ-_3207']); eq('KZ', 'Aktogay district (Karaganda Region)', ['KZ-KAR']); eq('CO', 'Antioquia (Abejorral, Belmira, Caldas, Caramanta), Cauca (Argelia)', ['CO-ANT', 'CO-CAU']);
});
test('見出しと細かい地区、1つの電文に複数の州', () => {
  eq('CL', 'Araucanía: Valle Longitudinal; Araucanía: Precordillera; Los Ríos: Litoral', ['CL-AR', 'CL-LR']); eq('AR', 'CHACO: LIBERTAD - SAN FERNANDO - TAPENAGA. SANTA FE: GRAL OBLIGADO. ', ['AR-H', 'AR-S']); eq('SA', 'Jowf region - Al Qurayyat : The entire governorate; Jowf region - Tubarjal : The entire governorate', ['SA-12']);
  eq('AU', 'New South Wales: Hunter Coast, Batemans Coast and Eden Coast', ['AU-_2654']); eq('SK', 'Vranov nad Topľou', ['SK-PV']); eq('ES', 'Costa - Miño de Pontevedra', ['ES-PO']); eq('IE', 'Cork; Dublin', ['IE-_78', 'IE-_5573', 'IE-_5574', 'IE-_5575', 'IE-_5576']); eq('TH', 'Songkhla Pattani Yala Narathiwat', ['TH-90', 'TH-94', 'TH-95', 'TH-96']);
  assert.equal(resolve('IT', 'Lombardia').c.length, 12); eq('HU', 'Northern Hungary', ['HU-BZ', 'HU-HE', 'HU-NO']);
});
test('中国は電文の番号の先頭2桁で決める', () => { eq('CN', 'Jinsha County', ['CN-GZ'], false, '52052341600000_20261230032950'); eq('CN', 'Laiyang City', ['CN-SD'], false, '370682Y0100000_20261229163237'); eq('CN', 'X', [], true, 'abc'); eq('CN', 'X', [], true, '99052341600000_1'); });
test('分からない地域が残るときは、必ず rest を立てる', () => {
  eq('DE', 'Stadt Wernigerode', [], true); eq('NO', 'Hardanger', [], true); eq('GB', 'Keswick Campsite', [], true); eq('CO', 'Pacific central; Pacific southern', [], true); eq('SE', 'Kattegat', [], true); eq('EC', 'Litoral y Sierra', [], true); eq('RU', 'North of Kuril islands', [], true); eq('FR', '', [], true); eq('XX', 'Anything', [], true);
  const r = resolve('FI', 'Lapland; Northern Lake Saimaa'); assert.deepEqual(r, { c: ['FI-10'], rest: true });
});
test('国×現象にまとめるとき、州・県ごとの最大と、特定できない警報の最大を残す', () => {
  const NOW = Date.parse('2026-12-27T02:50:00Z'), I = (src, s, areaDesc, o = {}) => ({ id: 'x' + areaDesc, event: 'wind', headline: 'wind', sent: '2026-12-27 01:00:00', expires: '2026-12-27 12:00:00', areaDesc, s, url: src + '/a.xml', ...o });
  const r = build({ lastUpdated: '2026-12-27 02:32:13', items: [I('id-inatews-id', 2, 'Bali'), I('id-inatews-id', 3, 'Bali'), I('id-inatews-id', 2, 'Lampung'), I('fr-meteofrance-xx', 2, 'Finistère; Manche'), I('fr-meteofrance-xx', 3, 'Somewhere at sea'), I('ca-msc-xx', 3, 'Red Bay to L\'Anse-au-Clair')] }, NOW).items;
  assert.deepEqual(r.map(i => [i.id.slice(0, 7), i.s, i.r, i.u]), [['CA:xRed', 3, {}, 3], ['ID:wind', 3, { 'ID-BA': 3, 'ID-LA': 2 }, 0], ['FR:wind', 3, { 'FR-29': 2, 'FR-50': 2 }, 3]]);
});
