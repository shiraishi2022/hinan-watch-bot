// 検証用の記録（RECORD=true）：発表の控え・実行ごとの記録・1時間ごとの状態。投稿の動きは変えないこと
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, mkdir } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run, summary } from '../src/main.mjs';
import { atom, entry, warn, detail, quake, fakeIo, ms } from './helpers.mjs';

const D = '2026-12-20T';
async function world(feeds, more) {
  const dir = await mkdtemp(path.join(tmpdir(), 'hwr-'));
  const w = { now: ms(D + '09:05'), feeds: { eqvol: atom([]), extra: atom([]), other: atom([]), ...feeds }, quakes: [], details: {}, ...(more || {}) };
  const io = fakeIo(w), data = path.join(dir, 'data'), arch = path.join(dir, 'archive-new');
  const env = { DATA_DIR: data, OUT_DIR: path.join(dir, 'out'), ARCHIVE_DIR: arch, RECORD: 'true', GITHUB_RUN_ID: '42', GITHUB_EVENT_NAME: 'workflow_dispatch' };
  const ls = async d => { try { return (await readdir(path.join(arch, d))).sort(); } catch (e) { return []; } };
  const feedRows = async () => { const out = []; for (const day of await ls('feed')) for (const f of await ls('feed/' + day)) out.push(...gunzipSync(await readFile(path.join(arch, 'feed', day, f))).toString('utf8').trim().split('\n').map(l => JSON.parse(l))); return out; };
  const runs = async () => { const out = []; for (const day of await ls('runs')) for (const f of await ls('runs/' + day)) out.push(JSON.parse(await readFile(path.join(arch, 'runs', day, f), 'utf8'))); return out; };
  const snap = async (d, h) => JSON.parse(await readFile(path.join(arch, 'snapshots', d, h + '.json'), 'utf8'));
  return { w, io, env, data, arch, ls, feedRows, runs, snap };
}

// 気象警報・注意報の電文本体（市町村ごと）。items は [市町村コード7桁, 警報・注意報の名前の並び]
function warnBody(items) {
  const body = '<Body xmlns="http://xml.kishou.go.jp/jmaxml1/body/meteorology1/"><Warning type="気象警報・注意報（市町村等）">'
    + items.map(([code, kinds]) => '<Item>' + kinds.map(k => '<Kind><Name>' + k + '</Name><Code>03</Code><Status>発表</Status></Kind>').join('') + '<Area><Name>x</Name><Code>' + code + '</Code></Area></Item>').join('')
    + '</Warning></Body>';
  return detail('気象警報・注意報（Ｈ２７）', '通常', '発表', body);
}

test('記録しない設定（RECORD なし）では、控えも実行の記録も作らない', async () => {
  const t = await world({ extra: atom([warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '09:00')]) });
  const { RECORD, ...env } = t.env;
  await run(t.io, env);
  assert.deepEqual(await t.ls(''), []);
});

test('発表の控え：判定しない発表も含めて全件を1回だけ残し、実行ごとに記録を1つ足す', async () => {
  const quakeEntry = entry('震度速報', '気象庁', '震度速報', '震度３以上が観測された地域をお知らせします。', D + '08:50');
  const a = warn('石川県', '金沢地方気象台', '能登では、高波に注意してください。', D + '08:55');
  const t = await world({ extra: atom([a]), eqvol: atom([quakeEntry]) });
  let r = await run(t.io, t.env);
  assert.equal(r.fatal, '');
  assert.equal(await readFile(path.join(t.arch, '.month'), 'utf8'), '2026-12');
  let rows = await t.feedRows();
  assert.deepEqual(rows.map(x => x.title).sort(), ['気象特別警報・警報・注意報', '震度速報'].sort());
  const w = rows.find(x => x.title === '気象特別警報・警報・注意報');
  assert.equal(w.author, '金沢地方気象台'); assert.equal(w.sev, 2); assert.equal(w.pref, 16); assert.equal(w.updated, '2026-12-20T08:55:00.000+09:00');
  assert.equal(rows.find(x => x.title === '震度速報').sev, null, '判定しない発表も控える');
  // 5分後：同じフィード → 重ねて残さない。新しい発表だけ足す
  const b = warn('富山県', '富山地方気象台', '東部では、雷に注意してください。', D + '09:08');
  t.w.feeds.extra = atom([b, a]); t.w.now = ms(D + '09:10'); r = await run(t.io, t.env);
  rows = await t.feedRows(); assert.equal(rows.length, 3); assert.equal(rows.filter(x => x.author === '富山地方気象台').length, 1);
  const rs = await t.runs();
  assert.equal(rs.length, 2);
  assert.equal(rs[0].run, '42'); assert.equal(rs[0].trigger, 'workflow_dispatch'); assert.equal(rs[0].mode, 'dry');
  assert.equal(rs[0].at, '2026-12-20T09:05:00.000+09:00'); assert.equal(rs[0].archived, 2); assert.equal(rs[1].archived, 1);
  assert.deepEqual(rs[0].snapshots, ['2026-12-20T09:00:00.000+09:00']); assert.deepEqual(rs[1].snapshots, [], '同じ時の状態は1回だけ');
  assert.match(summary(r, t.w.now), /検証用の記録：発表の控え 1件/);
  const meta = JSON.parse(await readFile(path.join(t.data, 'record.json'), 'utf8'));
  assert.equal(meta.hw.extra, ms(D + '09:08'));
});

test('発表の控え：前回との間が抜けたら、その系統の長期フィードも読んで控える', async () => {
  const t = await world({ extra: atom([warn('石川県', '金沢地方気象台', '能登では、高波に注意してください。', D + '09:00')]) });
  await run(t.io, t.env);
  // 3時間止まっていた。高頻度フィードには最近の分しかないが、長期フィードには間の発表も載っている
  const mid = warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '10:30'), late = warn('石川県', '金沢地方気象台', '能登では、高波に注意してください。', D + '12:00');
  t.w.feeds.extra = atom([late]); t.w.feeds.extra_l = atom([late, mid]); t.w.now = ms(D + '12:05');
  t.w.calls.length = 0; await run(t.io, t.env);
  assert.ok(t.w.calls.some(c => /extra_l\.xml$/.test(c.url)));
  const rows = await t.feedRows();
  assert.deepEqual(rows.map(x => x.updated.slice(11, 16)).sort(), ['09:00', '10:30', '12:00']);
});

test('電文本体：危険度3以上だけ控える。読めなかったら次の実行でもう一度', async () => {
  const hi = warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '09:00');
  const lo = warn('富山県', '富山地方気象台', '東部では、高波に注意してください。', D + '09:01');
  const t = await world({ extra: atom([hi, lo]) }, { detailFail: true });
  await run(t.io, t.env);
  assert.deepEqual(await t.ls('xml'), []);
  assert.equal(JSON.parse(await readFile(path.join(t.data, 'record.json'), 'utf8')).pending.length, 1);
  t.w.detailFail = false; t.w.details[hi.id] = detail('気象特別警報・警報・注意報', '通常', '発表', '<Body>本体</Body>');
  t.w.now = ms(D + '09:10'); await run(t.io, t.env);
  const files = await t.ls('xml/2026-12-20');
  assert.deepEqual(files, [hi.id.split('/').pop() + '.gz']);
  assert.match(gunzipSync(await readFile(path.join(t.arch, 'xml/2026-12-20', files[0]))).toString('utf8'), /本体/);
  assert.deepEqual(JSON.parse(await readFile(path.join(t.data, 'record.json'), 'utf8')).pending, []);
  // 控え済みの本体は、次の実行で読み直さない
  t.w.calls.length = 0; t.w.now = ms(D + '09:15'); await run(t.io, t.env);
  assert.equal(t.w.calls.filter(c => c.url === hi.id).length, 0);
});

test('1時間ごとの状態：官署ごとに最新の発表を「出ていたもの」とし、警報の電文本体から市区町村を読む', async () => {
  const w1 = warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '08:30');
  const t = await world({ extra: atom([w1]) });
  t.w.details[w1.id] = warnBody([['1720400', ['波浪警報', '強風注意報']], ['1720100', ['強風注意報']], ['1720100', ['大雨注意報']]]);
  await run(t.io, t.env);
  let s = await t.snap('2026-12-20', '09');
  assert.equal(s.at, '2026-12-20T09:00:00.000+09:00'); assert.equal(s.late, false); assert.equal(s.partial, false);
  assert.equal(s.pref['16'], 3); assert.deepEqual(s.count.bySev, [0, 0, 1, 0, 0]);
  assert.deepEqual(s.muni, { '17204': { lv: 3, kinds: ['波浪警報', '強風注意報'] } }, '市区町村は危険度3以上だけ');
  assert.equal(s.inEffect.length, 1); assert.equal(s.inEffect[0].place, '金沢地方気象台');
  assert.ok(s.rules.siteCore && s.rules.siteRules);
  assert.equal(t.w.calls.filter(c => c.url === w1.id).length, 1, '本体は1回だけ読み、控えにも残す');
  assert.deepEqual(await t.ls('xml/2026-12-20'), [w1.id.split('/').pop() + '.gz']);
  // 同じ官署が注意報に切り替え → 次の正時の状態では警報はない
  const w2 = warn('石川県', '金沢地方気象台', '能登では、高波に注意してください。', D + '09:40');
  t.w.feeds.extra = atom([w2, w1]); t.w.now = ms(D + '10:03'); await run(t.io, t.env);
  s = await t.snap('2026-12-20', '10');
  assert.equal(s.pref['16'], 2); assert.deepEqual(s.muni, {}); assert.deepEqual(s.inEffect, []);
  assert.equal((await t.snap('2026-12-20', '09')).pref['16'], 3, '09時の状態は、そのときのまま');
});

test('止まっていた時間の状態は、6時間までさかのぼって作る（late の印つき）', async () => {
  const t = await world({});
  await run(t.io, t.env);
  t.w.now = ms(D + '12:04'); await run(t.io, t.env);
  assert.deepEqual(await t.ls('snapshots/2026-12-20'), ['09.json', '10.json', '11.json', '12.json']);
  assert.equal((await t.snap('2026-12-20', '10')).late, true); assert.equal((await t.snap('2026-12-20', '12')).late, false);
});

test('長期フィードは、正時のあと最初の実行で1回だけ読む（間が抜けていないとき）', async () => {
  const old = n => atom([entry('府県気象情報', n, '大雨に関する石川県気象情報', '雨の見通し。', D + '08:00')]);
  const t = await world({ eqvol: old('気象庁'), extra: old('金沢地方気象台'), other: old('気象庁') });   // 高頻度フィードに前回より前の分が載っている
  const long = () => t.w.calls.filter(c => /_l\.xml$/.test(c.url)).map(c => c.url.split('/').pop()).sort();
  await run(t.io, t.env);   // はじめての実行は、投稿の処理が3つとも読む。記録のためには読み直さない
  assert.deepEqual(long(), ['eqvol_l.xml', 'extra_l.xml', 'other_l.xml']);
  t.w.calls.length = 0; t.w.now = ms(D + '09:10'); await run(t.io, t.env); assert.deepEqual(long(), []);
  t.w.calls.length = 0; t.w.now = ms(D + '10:03'); await run(t.io, t.env); assert.deepEqual(long(), ['extra_l.xml', 'other_l.xml']);
});

test('記録に失敗しても、投稿の処理は止めない', async () => {
  const t = await world({ extra: atom([warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '09:00')]) });
  await mkdir(path.join(t.data, 'record.json'), { recursive: true });   // record.json がフォルダで書けない
  const r = await run(t.io, t.env);
  assert.equal(r.fatal, ''); assert.ok(r.warnings.some(x => /検証用の記録を残せませんでした/.test(x)));
  const rs = await t.runs(); assert.equal(rs.length, 1); assert.equal(rs[0].archived, null);
});

test('記録を始めたとき（すでに動いている投稿の処理に足したとき）は、長期フィードの分もまとめて控える', async () => {
  const recent = warn('石川県', '金沢地方気象台', '能登では、高波に注意してください。', D + '09:00');
  const ash = entry('降灰予報（定時）', '気象庁', '火山名　桜島　降灰予報（定時）', '噴火が発生した場合には…', D + '08:58');
  const t = await world({ eqvol: atom([ash]), extra: atom([recent]), extra_l: atom([recent, warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', '2026-12-15T06:00')]) });
  const { RECORD, ...off } = t.env;
  await run(t.io, off);                                     // 記録なしで動いていた
  t.w.calls.length = 0; t.w.now = ms(D + '09:10');
  await run(t.io, t.env);                                   // 記録を始める（投稿の処理は長期フィードを読まない）
  assert.deepEqual(t.w.calls.filter(c => /_l\.xml$/.test(c.url)).map(c => c.url.split('/').pop()).sort(), ['eqvol_l.xml', 'extra_l.xml', 'other_l.xml']);
  const rows = await t.feedRows();
  assert.deepEqual(rows.filter(x => x.feed.startsWith('extra')).map(x => x.updated.slice(0, 16)).sort(), ['2026-12-15T06:00', '2026-12-20T09:00']);
});

test('地震一覧：最初は過去の分もすべて、次からは新しいものと中身の変わったものだけを、そのまま控える', async () => {
  const q = (eid, maxi, ttl) => quake(eid, ttl || '震源・震度情報', '2026-12-18T21:55', { anm: '北海道東方沖', mag: '7.2', maxi });
  const a = q('20261218215500', '5+'), b = q('20261101000000', '1');
  const t = await world({}, { quakes: [a, b] });
  const saved = async () => { const out = []; for (const d of await t.ls('quakes')) for (const f of await t.ls('quakes/' + d)) out.push(gunzipSync(await readFile(path.join(t.arch, 'quakes', d, f))).toString('utf8').trim().split('\n').map(l => JSON.parse(l))); return out; };
  await run(t.io, t.env);
  assert.deepEqual(await saved(), [[b, a]], '過去の分も、古い順に、書かれているとおり残す');
  t.w.now = ms(D + '09:10'); await run(t.io, t.env);
  assert.equal((await saved()).length, 1, '変わりがなければ足さない');
  const c = q('20261220091100', '2'), a2 = { ...a, mag: '7.1' };
  t.w.quakes = [c, a2, b]; t.w.now = ms(D + '09:15'); await run(t.io, t.env);
  assert.deepEqual((await saved())[1], [a2, c]);
  assert.deepEqual((await t.runs()).map(r => r.quakes), [2, 0, 2]);
});

test('地震一覧が読めなくても、ほかの記録と投稿の処理は続け、次の実行でまとめて控える', async () => {
  const t = await world({}, { quakes: { broken: true } });
  const r = await run(t.io, t.env);
  assert.equal(r.fatal, ''); assert.deepEqual(await t.ls('quakes'), []); assert.equal((await t.runs())[0].quakes, null);
  assert.ok((await t.runs())[0].problems.some(x => /地震一覧/.test(x))); assert.equal((await t.ls('snapshots/2026-12-20')).length, 1);
  t.w.quakes = [quake('20261218215500', '震源・震度情報', '2026-12-18T21:55', { maxi: '5+' })]; t.w.now = ms(D + '09:10');
  await run(t.io, t.env); assert.equal((await t.runs())[1].quakes, 1);
});
