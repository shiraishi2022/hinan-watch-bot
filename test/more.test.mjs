// 鍵の点検、状態の置き場（git）、画像づくり、サイトとの読み取りの一致を確かめる
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { refreshToken } from '../src/token.mjs';
import { pushCards } from '../src/host.mjs';
import { renderCards } from '../src/render.mjs';
import { compose } from '../src/compose.mjs';
import { decide, plan, emptyState } from '../src/decide.mjs';
import { Core, SITE_CORE_DIGEST } from '../src/site-core.mjs';
import { atom, entry, warn, quake, fakeIo, ms, detail, tsunamiBody } from './helpers.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), TOKEN = 'IGTEST-SECRET-TOKEN-0123456789', D = '2026-12-20T';
const tmp = () => mkdtemp(path.join(tmpdir(), 'hw-'));
const sh = (cwd, cmd, args, env) => execFileSync(cmd, args, { cwd, env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com', ...(env || {}) }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

test('鍵の点検：同じ鍵のまま延びる場合は、期限だけを記録する', async () => {
  const dir = await tmp(), w = { now: ms(D + '03:17'), ig: { token: TOKEN, refreshTo: TOKEN } }, io = fakeIo(w); let set = 0; io.setSecret = async () => { set++; };
  const r = await refreshToken(io, { DATA_DIR: dir, IG_ACCESS_TOKEN: TOKEN });
  assert.equal(r.fail, false); assert.equal(set, 0); assert.match(r.lines.join(''), /まで延ばしました/);
  const rec = JSON.parse(await readFile(path.join(dir, 'token.json'), 'utf8'));
  assert.equal(rec.auto, true); assert.ok(rec.expiresAt > w.now + 59 * 86400000); assert.ok(!JSON.stringify(rec).includes(TOKEN));
});

test('鍵の点検：新しい鍵が返る場合は、SECRETS_PAT があれば入れ直す。なければ期限の見込みを知らせる', async () => {
  let dir = await tmp(), w = { now: ms(D + '03:17'), ig: { token: TOKEN, refreshTo: 'NEW-TOKEN-XYZ' } }, io = fakeIo(w); const got = []; io.setSecret = async (n, v) => { got.push([n, v]); };
  let r = await refreshToken(io, { DATA_DIR: dir, IG_ACCESS_TOKEN: TOKEN, SECRETS_PAT: 'pat', GITHUB_REPOSITORY: 'test/repo' });
  assert.deepEqual(got, [['IG_ACCESS_TOKEN', 'NEW-TOKEN-XYZ']]); assert.equal(r.fail, false); assert.ok(!r.lines.join('').includes('NEW-TOKEN-XYZ'));
  assert.ok(!(await readFile(path.join(dir, 'token.json'), 'utf8')).includes('NEW-TOKEN'));
  dir = await tmp(); w = { now: ms(D + '03:17'), ig: { token: TOKEN, refreshTo: 'NEW-TOKEN-XYZ' } }; io = fakeIo(w); io.setSecret = async () => { throw new Error('should not be called'); };
  r = await refreshToken(io, { DATA_DIR: dir, IG_ACCESS_TOKEN: TOKEN });
  assert.equal(r.fail, false); assert.match(r.lines.join(''), /残り約60日/);
  w.now += 50 * 86400000; r = await refreshToken(io, { DATA_DIR: dir, IG_ACCESS_TOKEN: TOKEN });
  assert.equal(r.fail, true, '残り2週間を切ったら失敗として知らせる'); assert.match(r.lines.join(''), /期限が近づいています/);
  r = await refreshToken(io, { DATA_DIR: dir, IG_ACCESS_TOKEN: TOKEN, RESET: 'true' }); assert.equal(r.fail, false);
});

test('鍵の点検：無効な鍵は失敗として知らせる。鍵がなければ何もしない', async () => {
  const dir = await tmp(), w = { now: ms(D + '03:17'), ig: { token: TOKEN, tokenBad: true } }, io = fakeIo(w);
  let r = await refreshToken(io, { DATA_DIR: dir, IG_ACCESS_TOKEN: TOKEN }); assert.equal(r.fail, true); assert.match(r.lines.join(''), /作り直して/);
  r = await refreshToken(io, { DATA_DIR: dir }); assert.equal(r.fail, false); assert.equal(w.calls.length, 1);
});

test('鍵の点検（新しい方式の鍵）：期限なし・期限あり・期限が分からない、を見分けて知らせる', async () => {
  const FB = 'EAATEST-SECRET-TOKEN-9876543210', mk = async more => { const dir = await tmp(), w = { now: ms(D + '03:17'), ig: { token: FB, facebook: true, ...more } }; return { dir, w, io: fakeIo(w) }; };
  let t = await mk({}); let r = await refreshToken(t.io, { DATA_DIR: t.dir, IG_ACCESS_TOKEN: FB });
  assert.equal(r.fail, false); assert.match(r.lines.join(''), /期限はありません/); assert.equal(JSON.parse(await readFile(path.join(t.dir, 'token.json'), 'utf8')).never, true);
  assert.ok(!t.w.calls.some(c => c.url.includes('refresh_access_token')), '以前の方式の延長は呼ばない'); assert.ok(t.w.calls.every(c => new URL(c.url).host === 'graph.facebook.com'));
  t = await mk({ expiresAt: Math.floor((ms(D + '03:17') + 40 * 86400000) / 1000) }); r = await refreshToken(t.io, { DATA_DIR: t.dir, IG_ACCESS_TOKEN: FB });
  assert.equal(r.fail, false); assert.match(r.lines.join(''), /残り約40日/);
  t = await mk({ expiresAt: Math.floor((ms(D + '03:17') + 5 * 86400000) / 1000) }); r = await refreshToken(t.io, { DATA_DIR: t.dir, IG_ACCESS_TOKEN: FB });
  assert.equal(r.fail, true); assert.match(r.lines.join(''), /期限が近づいています/);
  t = await mk({ debugFail: true }); r = await refreshToken(t.io, { DATA_DIR: t.dir, IG_ACCESS_TOKEN: FB });
  assert.equal(r.fail, false); assert.match(r.lines.join(''), /期限は確かめられませんでした/);
  t = await mk({ username: 'someone_else' }); r = await refreshToken(t.io, { DATA_DIR: t.dir, IG_ACCESS_TOKEN: FB });
  assert.equal(r.fail, true); assert.match(r.lines.join(''), /別のアカウント（someone_else）/);
  for (const f of [t.dir]) assert.ok(!(await readFile(path.join(f, 'token.json'), 'utf8')).includes(FB));
});

test('状態の置き場：data ブランチを作り、書き戻し、ほかの書き込みとぶつかっても載せ直す', async () => {
  const base = await tmp(), remote = path.join(base, 'remote.git'), work = path.join(base, 'work'), script = path.join(ROOT, 'tools', 'data-branch.sh');
  sh(base, 'git', ['init', '-q', '--bare', '-b', 'main', remote]);
  sh(base, 'git', ['clone', '-q', remote, work]); await writeFile(path.join(work, 'a.txt'), 'main\n'); await writeFile(path.join(work, '.gitignore'), 'data/\n');
  sh(work, 'git', ['add', '-A']); sh(work, 'git', ['commit', '-q', '-m', 'init']); sh(work, 'git', ['push', '-q', 'origin', 'HEAD:main']);
  const fresh = async () => { const d = path.join(base, 'w' + Math.random().toString(36).slice(2)); sh(base, 'git', ['clone', '-q', '--depth=1', 'file://' + remote, d]); return d; };
  let w1 = await fresh(); sh(w1, 'bash', [script, 'open']);
  assert.ok(!existsSync(path.join(w1, 'data', 'a.txt')), '本体のファイルは data に入らない');
  await writeFile(path.join(w1, 'data', 'state.json'), '{"n":1}\n'); sh(w1, 'bash', [script, 'save']);
  assert.equal(sh(base, 'git', ['--git-dir', remote, 'show', 'data:state.json']), '{"n":1}');
  assert.equal(sh(base, 'git', ['--git-dir', remote, 'show', 'main:a.txt']), 'main', '本体の枝は変わらない');
  const w2 = await fresh(), w3 = await fresh(); sh(w2, 'bash', [script, 'open']); sh(w3, 'bash', [script, 'open']);
  assert.equal(await readFile(path.join(w2, 'data', 'state.json'), 'utf8'), '{"n":1}\n');
  await writeFile(path.join(w2, 'data', 'state.json'), '{"n":2}\n'); sh(w2, 'bash', [script, 'save']);
  await writeFile(path.join(w3, 'data', 'token.json'), '{"t":1}\n'); sh(w3, 'bash', [script, 'save']);   // w2 が先に書いたあとで保存する
  assert.equal(sh(base, 'git', ['--git-dir', remote, 'show', 'data:state.json']), '{"n":2}'); assert.equal(sh(base, 'git', ['--git-dir', remote, 'show', 'data:token.json']), '{"t":1}');
  const w4 = await fresh(); sh(w4, 'bash', [script, 'open']); sh(w4, 'bash', [script, 'save']);   // 変更がなければ何も足さない
  assert.equal(sh(base, 'git', ['--git-dir', remote, 'rev-list', '--count', 'data']), '3');
});

test('画像の置き場：cards ブランチを、今回の画像だけの1コミットに置き換える', async () => {
  const base = await tmp(), remote = path.join(base, 'remote.git'), work = path.join(base, 'work');
  sh(base, 'git', ['init', '-q', '--bare', '-b', 'main', remote]); sh(base, 'git', ['clone', '-q', remote, work]);
  await writeFile(path.join(work, 'a.txt'), 'main\n'); sh(work, 'git', ['add', '-A']); sh(work, 'git', ['commit', '-q', '-m', 'init']); sh(work, 'git', ['push', '-q', 'origin', 'HEAD:main']);
  await mkdir(path.join(work, 'out'), { recursive: true });
  const mk = async n => { const f = path.join(work, 'out', n + '.jpg'); await writeFile(f, 'jpeg-' + n); return { id: n, file: f }; };
  const seen = [], io = { sleep: async () => {}, fetch: async u => { seen.push(u); return { ok: true, headers: { get: () => 'image/jpeg' }, body: null }; } };
  const cwd = process.cwd(); process.chdir(work);
  try {
    process.env.GIT_CONFIG_GLOBAL = '/dev/null';
    const a = await pushCards(io, [await mk('hw-1'), await mk('hw-2')], { GITHUB_REPOSITORY: 'owner/repo' });
    assert.equal(a.urls['hw-1'], 'https://raw.githubusercontent.com/owner/repo/' + a.sha + '/hw-1.jpg'); assert.deepEqual(seen, Object.values(a.urls));
    assert.equal(sh(base, 'git', ['--git-dir', remote, 'ls-tree', '--name-only', 'cards']), 'hw-1.jpg\nhw-2.jpg');
    const b = await pushCards(io, [await mk('hw-3')], { GITHUB_REPOSITORY: 'owner/repo', IMAGE_URL_TEMPLATE: 'https://cdn.jsdelivr.net/gh/{repo}@{sha}/{file}' });
    assert.equal(b.urls['hw-3'], 'https://cdn.jsdelivr.net/gh/owner/repo@' + b.sha + '/hw-3.jpg');
    assert.equal(sh(base, 'git', ['--git-dir', remote, 'ls-tree', '--name-only', 'cards']), 'hw-3.jpg');
    assert.equal(sh(base, 'git', ['--git-dir', remote, 'rev-list', '--count', 'cards']), '1', '履歴はためない');
    assert.equal(sh(base, 'git', ['--git-dir', remote, 'show', 'cards:hw-3.jpg']), 'jpeg-hw-3');
    io.fetch = async () => ({ ok: false, headers: { get: () => 'text/plain' }, body: null });
    await assert.rejects(pushCards(io, [await mk('hw-4')], { GITHUB_REPOSITORY: 'owner/repo' }), /外から読めません/);
  } finally { process.chdir(cwd); delete process.env.GIT_CONFIG_GLOBAL; }
});

// JPEG の寸法を、ファイルの中の印（SOF）から読む
function jpegSize(buf) {
  assert.equal(buf[0], 0xFF); assert.equal(buf[1], 0xD8);
  for (let i = 2; i < buf.length;) { const m = buf[i + 1], len = buf.readUInt16BE(i + 2); if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7), comps: buf[i + 9] }; i += 2 + len; }
  throw new Error('no SOF');
}

test('画像：1080×1350 の JPEG ができ、文字が枠からはみ出さない（いちばん長い見出し・本文・一覧でも）', async () => {
  const now = ms(D + '09:30'), dir = await tmp(), jobs = [];
  const add = (items, extra) => { const d = decide(items, emptyState(now - 3600000), { now }); for (const post of plan(d.cands, d.state, { now, cfg: { maxPerRun: 10 } }).posts) { const c = compose(post, extra); jobs.push({ id: c.id, card: { ...c.card, sample: true }, caption: c.caption }); } };
  const P = es => Core.parseAtom(atom(es));
  add(P([warn('石狩・空知・後志地方', '札幌管区気象台', '石狩地方では、暴風雪に警戒してください。後志地方では、高波に警戒してください。', D + '09:14')]));
  add(P([warn('奄美地方', '名瀬測候所', '【特別警報（大雨）】奄美地方では、土砂災害や低い土地の浸水、河川の増水に最大級の警戒をしてください。' + 'あいうえお'.repeat(120), D + '09:15')]));
  add(P(Core.PREFS.slice(0, 40).map((p, i) => warn(p[0], p[0] + '地方気象台', '海岸では、暴風や高波に警戒してください。', D + '09:' + String(10 + (i % 15))))));
  add(P([entry('記録的短時間大雨情報', '熊本地方気象台', '熊本県記録的短時間大雨情報', '９時熊本県で記録的短時間大雨　山鹿市付近で約１２０ミリ', D + '09:18')]));
  add(P([entry('指定河川洪水予報', '国土交通省 気象庁', '阿武隈川上流及び荒川（福島県）氾濫危険情報', '【警戒レベル４相当】阿武隈川上流では、氾濫危険水位に到達し、氾濫のおそれあり', D + '09:19')]));
  add(P([entry('津波警報・注意報・予報a', '気象庁', '大津波警報・津波警報・津波注意報', '大津波警報・津波警報を発表しました。ただちに避難してください。', D + '09:20')]), { tsunami: { prefSev: Object.fromEntries(Core.PREFS.map((p, i) => [i, i < 6 ? 5 : i < 20 ? 4 : 3])) } });
  add(Core.parseQuakes([quake('20261220091000', '震源・震度情報', D + '09:10', { anm: '北海道東方沖', mag: '7.2', maxi: '7', cod: '+43.2+147.5-40000/', int: Core.PREFS.slice(0, 12).map((p, i) => ({ code: String(i + 1).padStart(2, '0'), maxi: '5-', city: [] })) })]));
  assert.equal(jobs.length, 7);
  const out = await renderCards(jobs, dir);
  for (const r of out) {
    const buf = await readFile(r.file), s = jpegSize(buf);
    assert.deepEqual([s.w, s.h, s.comps], [1080, 1350, 3], r.id); assert.ok(buf.length > 30000 && buf.length < 8 * 1024 * 1024, r.id + ' ' + buf.length);
    assert.deepEqual(r.check.over, [], r.id + ' ' + JSON.stringify(r.check)); assert.equal(r.check.fontOk, true, r.id);
  }
  for (const j of jobs) { assert.ok([...j.caption].length <= 2200, j.id + ' caption ' + [...j.caption].length); assert.ok((j.caption.match(/#/g) || []).length <= 30); }
});

test('読み取り：Chrome（サイトと同じ仕組み）で読んだ結果と、このプログラムで読んだ結果が一致する', async () => {
  const { chromium } = await import('playwright-core');
  const src = await readFile(path.join(ROOT, 'src', 'site-core.mjs'), 'utf8');
  const code = src.slice(src.indexOf('const Core = (() => {'), src.indexOf('\n})();', src.indexOf('const Core = (() => {')) + 6);
  const feed = atom([warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '09:10'), warn('東京都', '気象庁', '注意報を解除します。', D + '09:11'),
    entry('気象警報・注意報（Ｈ２７）', '金沢地方気象台', '石川県気象警報・注意報', '能登では、高波に警戒してください。', D + '09:10'), entry('気象警報・注意報（Ｒ０６）', '金沢地方気象台', '石川県気象警報・注意報', '能登では、高波に警戒してください。', D + '09:10'),
    entry('土砂災害警戒情報', '熊本地方気象台', '熊本県土砂災害警戒情報', '＜概況＞降り続く大雨のため、非常に危険な状況です。 A & B < C', D + '09:12'), entry('津波警報・注意報・予報a', '気象庁', '大津波警報・津波警報・津波注意報', '津波警報を発表しました。', D + '09:13'),
    entry('震源・震度に関する情報', '気象庁', '震源・震度情報', '地震がありました。', D + '09:14'), entry('噴火警報・予報', '気象庁', '火山名　桜島　噴火警報（火口周辺）', '＜桜島に火口周辺警報（噴火警戒レベル３、入山規制）を切替＞', D + '09:15'),
    entry('指定河川洪水予報', '国土交通省 気象庁', '筑後川上流部氾濫警戒情報', '【警戒レベル３相当】筑後川上流部では、避難判断水位に到達し、今後、氾濫危険水位に到達する見込み', D + '09:16'), entry('地方海上警報', '函館地方気象台', '函館海上気象', '海上暴風警報　暴風に警戒', D + '09:17')]);
  const tsu = detail('津波警報・注意報・予報a', '通常', '発表', tsunamiBody([['岩手県', '津波警報'], ['宮城県', '津波注意報'], ['東京湾内湾', '津波注意報'], ['福島県', '津波予報（若干の海面変動）'], ['青森県太平洋沿岸', '警報解除']]));
  const mine = JSON.parse(JSON.stringify({ items: Core.parseAtom(feed), eq: Core.parseAtom(feed).eqStamp, tsu: Core.parseTsunami(tsu) }));
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage(); await page.setContent('<!doctype html><meta charset="utf-8">');
    const theirs = await page.evaluate(([c, f, t]) => { const Core = (0, eval)(c + '\nCore'); const items = Core.parseAtom(f); return JSON.parse(JSON.stringify({ items, eq: items.eqStamp, tsu: Core.parseTsunami(t) })); }, [code, feed, tsu]);
    assert.deepEqual(mine, theirs);
    assert.equal(mine.items.length, 8);   // 地震の電文は一覧の側で扱い、新旧2形式の重なりは片方だけ読む assert.deepEqual(mine.tsu, { 2: 4, 3: 3, 11: 3, 12: 3, 13: 3, 6: 1 }); assert.ok(mine.eq > 0);
  } finally { await browser.close(); }
  assert.match(SITE_CORE_DIGEST, /^[0-9a-f]{16}$/);
});
