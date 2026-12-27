// Bluesky への投稿を通しで確かめる（にせの通信。実際には何も投稿しない）
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run } from '../src/main.mjs';
import { facets, graphemes } from '../src/bluesky.mjs';
import { checkBluesky } from '../src/token.mjs';
import { decide, plan, emptyState } from '../src/decide.mjs';
import { composeEn as compose } from '../src/compose-en.mjs';
import { PROFILE } from '../src/profile.mjs';
import { atom, warn, fakeIo, ms } from './helpers.mjs';

const D = '2026-12-20T', PW = 'abcd-efgh-ijkl-mnop', DID = 'did:plc:test', JWT = 'JWT-SECRET';
const A = warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '09:10');
async function world() {
  const dir = await mkdtemp(path.join(tmpdir(), 'hwb-')), w = { now: ms(D + '09:00'), feeds: { eqvol: atom([]), extra: atom([]), other: atom([]) }, quakes: [], details: {} };
  const io = fakeIo(w), base = io.fetch, b = w.b = { calls: [], posts: [], profile: { displayName: 'ひなんウォッチ', description: '説明' } };
  io.fetch = async (url, init = {}) => {
    const u = new URL(url); if (u.host !== 'bsky.social') return base(url, init);
    const name = u.pathname.replace('/xrpc/', ''); b.calls.push({ name, url, init });
    const res = (status, j) => ({ ok: status < 300, status, text: async () => JSON.stringify(j) });
    if (b.down) throw new Error('network down');
    if (name === 'com.atproto.server.createSession') { const q = JSON.parse(init.body); return q.password === (b.pw || PW) ? res(200, { did: DID, handle: q.identifier, accessJwt: JWT, refreshJwt: 'R', active: !b.stopped, status: b.stopped }) : res(401, { error: 'AuthenticationRequired', message: 'Invalid identifier or password ' + q.password }); }
    if (init.headers.authorization !== 'Bearer ' + JWT) return res(401, { error: 'AuthMissing' });
    if (name === 'com.atproto.repo.getRecord') return b.profile ? res(200, { cid: 'c1', value: b.profile }) : res(400, { error: 'RecordNotFound' });
    if (name === 'com.atproto.repo.putRecord') { const q = JSON.parse(init.body); b.swap = q.swapRecord; b.profile = q.record; return res(200, { uri: 'x', cid: 'c2' }); }
    if (name === 'com.atproto.repo.listRecords') return res(200, { records: b.posts.map(value => ({ value })) });
    if (name === 'com.atproto.repo.uploadBlob') return b.limited ? res(429, { error: 'RateLimitExceeded' }) : res(200, { blob: { $type: 'blob', ref: { $link: 'bafkreib' }, mimeType: init.headers['content-type'], size: init.body.length } });
    if (name === 'com.atproto.repo.createRecord') { b.posts.unshift(JSON.parse(init.body).record); return res(200, { uri: 'at://' + DID + '/app.bsky.feed.post/3kabc', cid: 'c' }); }
    return res(404, { error: 'x' });
  };
  const env = { OVERSEAS: 'false', DATA_DIR: path.join(dir, 'data'), OUT_DIR: path.join(dir, 'out'), GITHUB_REPOSITORY: 'test/repo', POST_ENABLED: 'true', BSKY_HANDLE: '@Hinan.bsky.social', BSKY_APP_PASSWORD: PW };
  const next = async t => { w.feeds.extra = atom([A]); w.now = ms(D + (t || '09:15')); return run(io, env); };
  return { w, b, io, env, next };
}

test('Bluesky：1件投稿し、同じものは二度投稿しない。鍵は記録に残さない', async () => {
  const t = await world(); await run(t.io, t.env); assert.equal(t.b.posts.length, 0, 'はじめはプロフィールだけ');
  let r = await t.next(); assert.equal(r.mode, 'live'); assert.equal(r.posted.length, 1, JSON.stringify(r)); assert.equal(r.warnings.length, 0);
  const p = t.b.posts[0]; assert.match(p.text, /^🇯🇵 Japan: Weather warning – Ishikawa\n/); assert.match(p.text, /high waves/); assert.match(p.text, /20 Dec 2026, 09:10 JST/); assert.match(p.text, /our own scale/); assert.match(p.text, /Automated/); assert.deepEqual(p.langs, ['en']); assert.ok(!/[\u3040-\u30ff\u4e00-\u9fff]/.test(p.text + p.embed.images[0].alt), '日本語が残っていない'); assert.ok(graphemes(p.text) <= 300);
  assert.ok(p.embed.images[0].alt.endsWith(r.posted[0].post)); assert.equal(t.w.pushed.length, 0, '画像の置き場は使わない');
  assert.equal(r.posted[0].permalink, 'https://bsky.app/profile/' + DID + '/post/3kabc');
  assert.deepEqual(t.b.profile.labels.values, [{ val: 'bot' }]); assert.equal(t.b.profile.description, PROFILE.description); assert.equal(t.b.profile.displayName, 'Hinan Watch'); assert.ok(graphemes(PROFILE.description) <= 256); assert.equal(t.b.swap, 'c1');
  const all = await readFile(path.join(t.env.DATA_DIR, 'state.json'), 'utf8') + await readFile(path.join(t.env.DATA_DIR, 'log/2026-12.jsonl'), 'utf8'); assert.ok(!all.includes(PW) && !all.includes(JWT));
  r = await t.next('09:20'); assert.equal(r.posted.length, 0); assert.equal(t.b.posts.length, 1);
});

test('Bluesky：状態を失っても、投稿番号を見て二重投稿を防ぐ', async () => {
  const t = await world(); await run(t.io, t.env); await t.next();
  const t2 = await world(); await run(t2.io, t2.env); t2.b.posts.push(t.b.posts[0]);
  const r = await t2.next(); assert.equal(r.posted.length, 0); assert.equal(t2.b.posts.length, 1); assert.equal(r.skipped.filter(s => s.why === 'already').length, 1);
});

test('Bluesky：鍵がなければ試運転。鍵の間違い・停止・本来のパスワードでは投稿しない', async () => {
  let t = await world(); delete t.env.BSKY_APP_PASSWORD; let r = await run(t.io, t.env); assert.equal(r.mode, 'dry'); assert.equal(r.fatal, ''); assert.equal(r.warnings.length, 1);
  r = await t.next(); assert.equal(r.would.length, 1); assert.equal(t.b.calls.length, 0);
  t = await world(); t.b.pw = 'zzzz-zzzz-zzzz-zzzz'; await run(t.io, t.env); r = await t.next(); assert.match(r.fatal, /ログインできません/); assert.ok(!r.fatal.includes(PW)); assert.equal(r.notify, true);
  t.b.pw = PW; r = await t.next('09:20'); assert.equal(r.posted.length, 1, '直したら投稿される');
  t = await world(); t.b.stopped = 'takendown'; await run(t.io, t.env); r = await t.next(); assert.match(r.fatal, /停止/);
  t = await world(); t.env.BSKY_APP_PASSWORD = 'MyRealPassword1!'; await run(t.io, t.env); r = await t.next(); assert.match(r.fatal, /アプリパスワードの形/); assert.equal(t.b.calls.length, 0, '本来のパスワードは送らない'); assert.ok(!r.fatal.includes('MyReal'));
});

test('Bluesky：つながらない・回数の上限のときは、次の実行でもう一度試す', async () => {
  for (const k of ['down', 'limited']) {
    const t = await world(); await run(t.io, t.env); t.b[k] = true; let r = await t.next(); assert.equal(r.fatal, '', k); assert.equal(r.errors.length, 1); assert.equal(t.b.posts.length, 0);
    t.b[k] = false; r = await t.next('09:20'); assert.equal(r.posted.length, 1);
  }
});

test('Bluesky：週1回の点検', async () => {
  const t = await world(); assert.equal((await checkBluesky(t.io, t.env)).fail, false); t.b.pw = 'x'; assert.equal((await checkBluesky(t.io, t.env)).fail, true);
});

test('短い文：実際の発表すべてで300文字以内。目印の位置は UTF-8 のバイト数', async () => {
  const { items } = JSON.parse(await readFile(new URL('./fixtures/real-2026-12.json', import.meta.url), 'utf8'));
  let n = 0;
  for (const it of items) {
    const now = it.time + 60000 * 4, d = decide([it], emptyState(now - 3600000), { now });
    for (const post of plan(d.cands, d.state, { now }).posts) {
      const c = compose(post); n++; assert.ok(graphemes(c.short) <= 300, c.short); assert.ok(c.short.includes('https://saigai.hinan.org'));
      const buf = Buffer.from(c.short); for (const f of facets(c.short)) assert.match(buf.subarray(f.index.byteStart, f.index.byteEnd).toString(), /^(https:\/\/saigai\.hinan\.org|#[\p{L}\p{N}_]+)$/u);
      assert.ok(facets(c.short).length >= 3);
    }
  }
  assert.ok(n > 0, 'n=' + n);
});

test('短い文：地域が多いときは、途中で切らずに残りの数を書く', async () => {
  const t = await world(); await run(t.io, t.env);
  const ps = ['青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '新潟県', '富山県', '石川県', '福井県', '鳥取県', '島根県', '山口県', '長崎県', '佐賀県', '福岡県', '大分県', '宮崎県', '熊本県', '高知県'];
  t.w.feeds.extra = atom(ps.map(p => warn(p, p.replace(/県$/, '') + '地方気象台', '海岸では、暴風や高波に警戒してください。', D + '09:10'))); t.w.now = ms(D + '09:15');
  await run(t.io, t.env); const x = t.b.posts[0].text; assert.match(x, /for 20 areas/); assert.match(x, /; \+\d+ more\n/); assert.ok(graphemes(x) <= 300); assert.ok(['Aomori', 'Kochi', 'Oita', 'Tottori'].every(p => t.b.posts[0].embed.images[0].alt.includes(p)));
});

test('海外：通しで動かす。はじめは覚えるだけ、新しい警報は英語で1件、同じものは二度出さない。読めない配信があっても国内は投稿する', async () => {
  const t = await world(); t.env.OVERSEAS = ''; const fs = await import('node:fs/promises'); await fs.mkdir(t.env.DATA_DIR, { recursive: true });
  const put = items => fs.writeFile(path.join(t.env.DATA_DIR, 'world.json'), JSON.stringify({ at: t.w.now, upd: t.w.now, cover: { NO: ['Norwegian Meteorological Institute'] }, items }));
  const wind = { c: 'NO', h: 'wind', s: 4, ev: ['x'], a: 'Voss', t: 1, e: 0 }, snow = { ...wind, h: 'snow' };
  await put([wind]); let r = await run(t.io, t.env); assert.equal(t.b.posts.length, 0); assert.deepEqual(r.overseas.read, ['swic']);
  t.w.now = ms(D + '09:15'); await put([wind, snow]); r = await t.next('09:15'); assert.equal(r.errors.length, 0, JSON.stringify(r.errors)); assert.equal(t.b.posts.length, 2); assert.match(t.b.posts[1].text, /^🇯🇵 Japan/); assert.match(t.b.posts[0].text, /^🇳🇴 Norway: Snow \/ winter storm\nLevel 4\/5/);
  t.w.now = ms(D + '09:20'); await put([wind, snow]); r = await t.next('09:20'); assert.equal(t.b.posts.length, 2); assert.equal(r.posted.length, 0);
});
