// 台湾・韓国の中継（src/asia.mjs）。2026-12-27 の実際の配信の形をもとにした見本で確かめる（通信はしない）
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run, parseKr, krArea, splitTop, twCode, twNames, KMA, NCDR } from '../src/asia.mjs';

const T6 = `o StrongWind Advisory : Jeju-do(Chujado, West Jeju-si), Jeonnam-Gwangju통합시(Heuksando and Hongdo), Ulleungdo and Dokdo
o Wind Wave Advisory : Inner offshore waters of the southern part of the southern East Sea, All the sea areas around Jeju-do
o HeavySnow Warning : Jeju-do(Mountainous areas of Jeju-do), Jeonnam-Gwangju통합시(Yeonggwang Nagwol-myeon)
o HeavySnow Advisory : Five West Sea Islands, Chungcheongnam-do(Boryeong island areas), Jeonnam-Gwangju통합시(except Mokpo, Sinan(except Heuksan-myeon), Jindo)
`;
const kcap = (t6 = T6) => `<?xml version="1.0" encoding="UTF-8"?><alert xmlns="urn:oasis:names:tc:emergency:cap:1.2"><sent>2026-12-27T10:00:00+09:00</sent><info><parameter><valueName>t6</valueName><value>${t6}</value></parameter></info></alert>`;
const KL = 'https://www.weather.go.kr/w/repositary/xml/wrn/xml/KR.a_EN.xml';
const kfeed = `<?xml version="1.0"?><rss><channel><copyright>public domain</copyright><item><link>${KL}</link><pubDate>Sun, 27 Dec 2026 01:00:00 GMT</pubDate></item></channel></rss>`;
const TL = 'https://alerts.ncdr.nat.gov.tw/Capstorage/CWA/a.cap';
const tcap = `<?xml version="1.0" encoding="utf-8"?><alert xmlns="urn:oasis:names:tc:emergency:cap:1.2"><sent>2026-12-27T10:25:05+08:00</sent><info><severity>Moderate</severity><expires>2026-12-28T23:00:00+08:00</expires><senderName>中央氣象署</senderName><headline>陸上強風特報(黃色燈號)</headline><description>桃園市、臺東縣有強風</description><parameter><valueName>alert_color</valueName><value>黃色</value></parameter><area><areaDesc>桃園市</areaDesc><geocode><valueName>Taiwan_Geocode_103</valueName><value>68</value></geocode></area><area><areaDesc>臺東縣蘭嶼鄉</areaDesc><geocode><valueName>Taiwan_Geocode_103</valueName><value>1001416</value></geocode></area></info></alert>`;
const ent = (id, term, o = {}) => ({ id, title: term, updated: '2026-12-27T10:25:05+08:00', category: { '@term': term }, status: 'Actual', msgType: 'Update', link: { '@href': TL }, summary: { '#text': '台東縣' }, ...o });
const tfeed = es => JSON.stringify({ title: 'NCDR_CAP-即時防災資訊(Json)', updated: '2026-12-27T10:32:00+08:00', entry: es });
const net = map => { const n = []; const f = async u => { n.push(u); const v = map[u]; return v == null ? { ok: false, status: 404 } : { ok: true, text: async () => v }; }; f.calls = n; return f; };
const NOW = Date.parse('2026-12-27T10:40:00+08:00'), quiet = () => {};

test('韓国：発表中の一覧を道ごとに読み、海域だけの特報は載せない', () => {
  const r = parseKr(kcap());
  assert.deepEqual(r.items.map(i => i.ev), ['Strong Wind Advisory', 'Heavy Snow Warning', 'Heavy Snow Advisory']);
  assert.deepEqual(r.items[0].areas, ['KR-49', 'KR-46', 'KR-47']);
  assert.deepEqual(r.items[2].areas, ['KR-28', 'KR-44', 'KR-46', 'KR-29']);
  assert.equal(splitTop('a(b, c(d, e)), f').length, 2);
  assert.deepEqual(krArea('Nearshore waters'), []);
});
test('韓国：形が変わったら、空と見なさず失敗にする', () => {
  assert.throws(() => parseKr(kcap('something else'))); assert.throws(() => parseKr('<alert></alert>'));
  assert.deepEqual(parseKr(kcap('o None')).items, []);
});
test('台湾：地域コードと名前', () => { assert.equal(twCode('6301200'), 'TW-TPE'); assert.equal(twCode('10010'), 'TW-CYQ'); assert.equal(twCode('0902001'), 'TW-KIN'); assert.equal(twCode('999'), null); assert.deepEqual(twNames('台東縣と嘉義市'), ['TW-TTT', 'TW-CYI']); });
test('両方を読んで書き、続く特報の時刻を引き継ぎ、読んだ電文は読み直さない', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'asia-')), f = net({ [KMA]: kfeed, [KL]: kcap(), [NCDR]: tfeed([ent('a', '強風'), ent('b', '停水'), ent('c', '強風', { msgType: 'Cancel' })]), [TL]: tcap });
  const a = await run({ dir, fetch: f, now: NOW, log: quiet });
  assert.equal(a.tw.items.length, 1); assert.deepEqual(a.tw.items[0].areas, ['TW-TAO', 'TW-TTT']); assert.equal(a.tw.items[0].org, '中央氣象署'); assert.equal(a.kr.items[0].since, a.kr.issued);
  const f2 = net({ [KMA]: kfeed, [KL]: kcap().replace('T10:00', 'T12:00'), [NCDR]: tfeed([ent('a', '強風')]) }), b = await run({ dir, fetch: f2, now: NOW + 3e5, log: quiet });
  assert.equal(b.kr.items[0].since, a.kr.issued); assert.equal(b.tw.items[0].head, '陸上強風特報(黃色燈號)'); assert.ok(!f2.calls.includes(TL));
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'asia.json'), 'utf8')), b);
});
test('片方が読めないときは前の内容と時刻を残し、もう片方は更新する。期限切れは外す', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'asia-')); await run({ dir, fetch: net({ [KMA]: kfeed, [KL]: kcap(), [NCDR]: tfeed([ent('a', '強風')]), [TL]: tcap }), now: NOW, log: quiet });
  const b = await run({ dir, fetch: net({ [NCDR]: tfeed([ent('a', '強風')]) }), now: NOW + 48 * 36e5, log: quiet });
  assert.equal(b.kr.at, NOW); assert.equal(b.kr.items.length, 3); assert.match(b.kr.err, /404/); assert.equal(b.tw.at, NOW + 48 * 36e5); assert.equal(b.tw.items.length, 0);
});
test('台湾：電文が1つ読めなくても、一覧の要約から出す', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'asia-')), a = await run({ dir, fetch: net({ [NCDR]: tfeed([ent('a', '強風')]) }), now: NOW, log: quiet });
  assert.deepEqual(a.tw.items[0].areas, ['TW-TTT']); assert.equal(a.tw.miss, 1); assert.equal(a.kr.at, 0);
});
