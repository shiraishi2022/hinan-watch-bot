// Bluesky の投稿のリンク：見た目は https://saigai.hinan.org のまま、世界（地球儀）の表示で、場所が正面に来るように開く
import test from 'node:test';
import assert from 'node:assert/strict';
import { siteLink, composeEn, composeOverseas } from '../src/compose-en.mjs';
import { facets } from '../src/bluesky.mjs';
import { parseWorld } from '../src/overseas.mjs';
import { PROFILE } from '../src/profile.mjs';

test('行き先：世界の表示。場所が分かるときは中心の位置を付ける', () => {
  assert.equal(siteLink([]), 'https://saigai.hinan.org/?view=world'); assert.equal(siteLink([null, [NaN, 1]]), 'https://saigai.hinan.org/?view=world');
  assert.equal(siteLink([[35.68, 139.77]]), 'https://saigai.hinan.org/?view=world&at=35.7,139.8'); assert.equal(siteLink([[40, 140], [30, 130]]), 'https://saigai.hinan.org/?view=world&at=35,135');
  assert.equal(siteLink([[-18, 178], [-16, -178]]), 'https://saigai.hinan.org/?view=world&at=-17,-180');   // 日付変更線をまたぐとき
  assert.doesNotMatch(siteLink([[0.01, -0.01]]), /-0\b/);
});
test('本文の見た目は変えず、押したときの行き先だけを変える。別のサイトのアドレスは変えない', () => {
  const s = 'Japan: test\n\nhttps://saigai.hinan.org\nhttps://example.com/a #Japan', f = facets(s, siteLink([[36, 138]])).map(x => x.features[0]);
  assert.deepEqual(f.map(x => x.uri || x.tag), ['https://saigai.hinan.org/?view=world&at=36,138', 'https://example.com/a', 'Japan']); assert.equal(facets(s)[0].features[0].uri, 'https://saigai.hinan.org');
});
test('国内・海外の投稿のリンク', () => {
  const now = Date.parse('2026-12-29T00:00:00Z'), item = { type: 'atom', cat: 'warn', kind: '気象警報・注意報', head: '福井県気象警報・注意報', text: '高波に警戒してください。', place: '福井地方気象台', pref: 17, lat: 36.07, lon: 136.22, time: now };
  const d = composeEn({ type: 'single', level: 3, cands: [{ ids: ['a'], key: 'k', level: 3, why: 'new', item }] }); assert.equal(d.link, 'https://saigai.hinan.org/?view=world&at=36.1,136.2'); assert.match(d.short, /https:\/\/saigai\.hinan\.org\n/);
  const w = parseWorld({ items: [{ c: 'FR', h: 'wind', s: 4, ev: ['Vent'], a: 'Bretagne', t: now }], cover: { FR: ['Meteo-France', 46.2, 2.2] } }, now), us = { key: 'US|US-HI|High Wind Warning', c: 'US', h: 'wind', label: 'High Wind Warning', sev: 4, time: now, areas: ['Hawaii'], org: 'US National Weather Service' };
  assert.equal(composeOverseas({ type: 'country', level: 4, items: w }, now).link, 'https://saigai.hinan.org/?view=world&at=46.2,2.2'); assert.equal(composeOverseas({ type: 'country', level: 4, items: [us] }, now).link, 'https://saigai.hinan.org/?view=world&at=20.5,-157');
  assert.equal(composeOverseas({ type: 'digest', level: 3, items: [...w, us] }, now).link, 'https://saigai.hinan.org/?view=world');
});
test('プロフィールのリンク', () => { assert.ok(PROFILE.linkUrl.test('https://saigai.hinan.org')); assert.ok(PROFILE.linkUrl.test(PROFILE.linkTo)); assert.ok(!PROFILE.linkUrl.test('https://hinan.org/')); });
