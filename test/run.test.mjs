// 1回分の実行を通しで確かめる（気象庁と Instagram は、にせの通信に差し替える。実際には何も投稿しない）
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run, summary } from '../src/main.mjs';
import { client } from '../src/instagram.mjs';
import { atom, entry, warn, quake, detail, tsunamiBody, fakeIo, ms } from './helpers.mjs';

const D = '2026-12-20T', TOKEN = 'IGTEST-SECRET-TOKEN-0123456789';
async function world(feeds, more) {
  const dir = await mkdtemp(path.join(tmpdir(), 'hw-'));
  const w = { now: ms(D + '09:00'), feeds: { eqvol: atom([]), extra: atom([]), other: atom([]), ...feeds }, quakes: [], details: {}, ...(more || {}) };
  w.ig = { token: TOKEN, ...(w.ig || {}) };
  const io = fakeIo(w);
  const env = { DATA_DIR: path.join(dir, 'data'), OUT_DIR: path.join(dir, 'out'), GITHUB_REPOSITORY: 'test/repo', POST_TO: 'instagram' };
  const live = { ...env, IG_ACCESS_TOKEN: TOKEN, POST_ENABLED: 'true' };
  const logs = async () => { try { const d = path.join(env.DATA_DIR, 'log'); return (await Promise.all((await readdir(d)).map(f => readFile(path.join(d, f), 'utf8')))).join('').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch (e) { return []; } };
  const state = async mode => JSON.parse(await readFile(path.join(env.DATA_DIR, mode === 'dry' ? 'state.dry.json' : 'state.json'), 'utf8'));
  return { w, io, env, live, logs, state, dir };
}
const ig = w => w.calls.filter(c => c.url.includes('graph.instagram.com'));
const A = warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '09:10');

test('試運転：Instagram には一切つながず、投稿する内容だけを記録する', async () => {
  const t = await world({});
  let r = await run(t.io, t.env); assert.equal(r.mode, 'dry'); assert.equal(r.first, true); assert.equal(r.would.length, 0);
  t.w.feeds.extra = atom([A]); t.w.now = ms(D + '09:15');
  r = await run(t.io, t.env);
  assert.equal(r.would.length, 1); assert.match(r.would[0].title, /【気象警報】石川県　高波/);
  assert.equal(ig(t.w).length, 0);
  assert.deepEqual(t.w.pushed.length, 1);   // 見本の画像は置く
  const cap = await readFile(path.join(t.env.OUT_DIR, 'cards', t.w.pushed[0] + '.txt'), 'utf8');
  assert.match(cap, /危険度 3／5（警報級）/); assert.match(cap, /12月20日（日）9時10分 発表/); assert.match(cap, /自動で投稿しています/); assert.match(cap, /公式の「警戒レベル」そのものではありません/);
  t.w.now = ms(D + '09:20'); r = await run(t.io, t.env); assert.equal(r.would.length, 0);   // 同じものは二度出さない
  assert.equal((await t.logs()).filter(l => l.event === 'would-post').length, 1);
  assert.match(summary(r, t.w.now), /試運転/);
});

test('鍵がないのに POST_ENABLED=true のときは、試運転として動く', async () => {
  const t = await world({ extra: atom([]) });
  const r = await run(t.io, { ...t.env, POST_ENABLED: 'true' });
  assert.equal(r.mode, 'dry'); assert.equal(r.warnings.length, 1);
});

test('本番：決まった手順で1件投稿し、同じものは二度投稿しない', async () => {
  const t = await world({});
  let r = await run(t.io, t.live); assert.equal(r.mode, 'live'); assert.equal(ig(t.w).length, 0);   // 投稿するものがなければ Instagram にはつながない
  t.w.feeds.extra = atom([A]); t.w.now = ms(D + '09:15'); t.w.calls.length = 0;
  r = await run(t.io, t.live);
  assert.equal(r.posted.length, 1, JSON.stringify(r)); assert.equal(r.fatal, '');
  const calls = ig(t.w).map(c => c.method + ' ' + new URL(c.url).pathname);
  assert.deepEqual(calls, ['GET /me', 'GET /17841400000000001/content_publishing_limit', 'GET /17841400000000001/media', 'POST /17841400000000001/media', 'GET /1001', 'POST /17841400000000001/media_publish', 'GET /M1001']);
  assert.ok(ig(t.w).every(c => c.auth === 'Bearer ' + TOKEN && !c.url.includes(TOKEN)), '鍵はヘッダーで送り、アドレスには入れない');
  const p = t.w.posted[0];
  assert.equal(p.image_url, 'https://raw.githubusercontent.com/test/repo/abc123/' + r.posted[0].post + '.jpg');
  assert.ok(p.caption.includes(r.posted[0].post)); assert.ok([...p.caption].length <= 2200); assert.ok((p.caption.match(/#/g) || []).length <= 30); assert.ok(p.alt_text.length > 10 && [...p.alt_text].length <= 1000);
  assert.equal(r.posted[0].permalink, 'https://www.instagram.com/p/TEST1001/');
  const st = await t.state('live'); assert.equal(Object.values(st.seen).filter(s => s.d === 'posted').length, 1); assert.equal(st.posts.length, 1);
  assert.ok(!JSON.stringify(st).includes(TOKEN) && !JSON.stringify(await t.logs()).includes(TOKEN), '状態と記録に鍵を書かない');
  t.w.now = ms(D + '09:20'); t.w.calls.length = 0;
  r = await run(t.io, t.live); assert.equal(r.posted.length, 0); assert.equal(ig(t.w).length, 0);
  const lg = (await t.logs()).filter(l => l.event === 'posted'); assert.equal(lg.length, 1); assert.equal(lg[0].delayMin, 5); assert.equal(lg[0].issued, '2026-12-20T09:10:00.000+09:00');
});

test('本番に切り替えた直後：すでに出ている警報は投稿しない', async () => {
  const t = await world({ extra: atom([warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '06:00')]) });
  const r = await run(t.io, t.live); assert.equal(r.posted.length, 0); assert.equal(t.w.posted.length, 0);
  assert.match(summary(r, t.w.now), /はじめての実行/);
});

test('鍵が別のアカウントのものなら投稿しない', async () => {
  const t = await world({}, { ig: { username: 'someone_else' } });
  await run(t.io, t.live); t.w.feeds.extra = atom([A]); t.w.now = ms(D + '09:15');
  const r = await run(t.io, t.live);
  assert.equal(t.w.posted.length, 0); assert.match(r.fatal, /別のアカウント（someone_else）/);
});

test('鍵の期限切れ：投稿せずに止まり、知らせは6時間に1回', async () => {
  const t = await world({}, { ig: { tokenBad: true } });
  await run(t.io, t.live); t.w.feeds.extra = atom([A]); t.w.now = ms(D + '09:15');
  let r = await run(t.io, t.live);
  assert.match(r.fatal, /鍵が無効か、期限が切れています/); assert.equal(r.notify, true); assert.ok(!r.fatal.includes(TOKEN));
  t.w.now = ms(D + '09:20'); r = await run(t.io, t.live); assert.equal(r.notify, false);
  t.w.ig.tokenBad = false; t.w.now = ms(D + '09:25'); r = await run(t.io, t.live);   // 鍵を入れ直したら、まだ新しいものは投稿される
  assert.equal(r.posted.length, 1); assert.equal(r.fatal, '');
});

test('エラーの文面に鍵が出ない', async () => {
  const w = { now: 0 }, io = fakeIo(w); w.ig.token = 'OTHER';
  io.fetch = async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ error: { message: 'bad token ' + TOKEN, code: 190 } }) });
  await assert.rejects(client(io, TOKEN).account('hinan.watch'), e => e.auth === true && !e.message.includes(TOKEN) && e.message.includes('***'));
});

test('二重投稿の防止：最近の投稿に同じ番号があれば投稿しない', async () => {
  const t = await world({});
  await run(t.io, t.live); t.w.feeds.extra = atom([A]); t.w.now = ms(D + '09:15');
  const dry = await world({}); await run(dry.io, dry.env); dry.w.feeds.extra = t.w.feeds.extra; dry.w.now = t.w.now;
  const id = (await run(dry.io, dry.env)).would[0].post;   // 同じ発表からは、いつも同じ番号が作られる
  t.w.ig.captions = ['【気象警報】石川県 …\n' + id];
  const r = await run(t.io, t.live);
  assert.equal(r.posted.length, 0); assert.equal(t.w.posted.length, 0); assert.equal(r.skipped.filter(s => s.why === 'already').length, 1);
  t.w.now = ms(D + '09:20'); t.w.calls.length = 0; await run(t.io, t.live); assert.equal(ig(t.w).length, 0);
});

test('訓練の電文・取り消された電文は投稿しない。本体が読めないときは次の実行に回す', async () => {
  const mk = async status => { const t = await world({}); await run(t.io, t.live); t.w.feeds.extra = atom([A]); t.w.now = ms(D + '09:15'); return t; };
  let t = await mk(); t.w.details[A.id] = detail('気象警報・注意報', '訓練', '発表');
  let r = await run(t.io, t.live); assert.equal(t.w.posted.length, 0); assert.equal(r.skipped.filter(s => s.why === 'drill').length, 1);
  t.w.details[A.id] = detail('気象警報・注意報', '通常', '発表'); t.w.now = ms(D + '09:20'); r = await run(t.io, t.live); assert.equal(t.w.posted.length, 0, '一度見送ると決めたものは蒸し返さない');
  t = await mk(); t.w.details[A.id] = detail('気象警報・注意報', '通常', '取消');
  r = await run(t.io, t.live); assert.equal(t.w.posted.length, 0); assert.equal(r.skipped.filter(s => s.why === 'cancelled').length, 1);
  t = await mk(); t.w.detailFail = true;
  r = await run(t.io, t.live); assert.equal(t.w.posted.length, 0); assert.equal(r.held.length, 1);
  t.w.detailFail = false; t.w.now = ms(D + '09:20'); r = await run(t.io, t.live); assert.equal(t.w.posted.length, 1);
});

test('Instagram 側の残り回数がなければ次の実行に回す', async () => {
  const t = await world({}, { ig: { used: 49, total: 100 } });
  await run(t.io, t.live); t.w.feeds.extra = atom([A]); t.w.now = ms(D + '09:15');
  let r = await run(t.io, t.live); assert.equal(t.w.posted.length, 0); assert.equal(r.held.length, 1);   // 50件を上限として、余裕を2件残す
  t.w.ig.used = 10; t.w.now = ms(D + '09:20'); r = await run(t.io, t.live); assert.equal(t.w.posted.length, 1);
});

test('画像の受け付けに失敗したら、投稿済みにせず、次の実行でもう一度試す', async () => {
  const t = await world({}, { ig: { status: ['IN_PROGRESS', 'ERROR'] } });
  await run(t.io, t.live); t.w.feeds.extra = atom([A]); t.w.now = ms(D + '09:15');
  let r = await run(t.io, t.live); assert.equal(t.w.posted.length, 0); assert.equal(r.errors.length, 1); assert.equal(r.fatal, '');
  t.w.ig.status = ['IN_PROGRESS', 'FINISHED']; t.w.now = ms(D + '09:20');
  r = await run(t.io, t.live); assert.equal(t.w.posted.length, 1); assert.ok(t.w.slept >= 2000, '準備ができるまで待つ');
});

test('画像を置けなかったら投稿しない', async () => {
  const t = await world({}, { pushFail: true });
  await run(t.io, t.live); t.w.feeds.extra = atom([A]); t.w.now = ms(D + '09:15');
  const r = await run(t.io, t.live); assert.equal(t.w.posted.length, 0); assert.match(r.fatal, /push failed/);
  assert.equal(ig(t.w).filter(c => c.method === 'POST').length, 0);
});

test('気象庁が読めなくても止まらない', async () => {
  const t = await world({}, { feedFail: ['extra', 'eqvol', 'other'] });
  const r = await run(t.io, t.live); assert.equal(r.errors.length, 3); assert.equal(r.fatal, ''); assert.equal(r.posted.length, 0);
});

test('長期フィードは、はじめての実行と、間があいたときだけ読む（1時間に1回まで）', async () => {
  const t = await world({ extra: atom([warn('東京都', '気象庁', '注意報を解除します。', D + '08:55')]), eqvol: atom([entry('降灰予報（定時）', '気象庁', '火山名　桜島　降灰予報（定時）', '噴火が発生した場合には…', D + '08:00')]), other: atom([entry('生物季節観測', '気象庁', '生物季節観測報告', 'x', D + '08:00')]) });
  const long = () => t.w.calls.filter(c => /_l\.xml$/.test(c.url)).length;
  await run(t.io, t.live); assert.equal(long(), 3);                                        // はじめて
  t.w.calls.length = 0; t.w.now = ms(D + '09:05'); await run(t.io, t.live); assert.equal(long(), 0);   // 続けて動いているとき
  t.w.calls.length = 0; t.w.now = ms(D + '09:10'); await run(t.io, t.live); assert.equal(long(), 0);
  // 2時間止まっていて、その間の分が高頻度フィードから消えているとき
  t.w.calls.length = 0; t.w.now = ms(D + '11:10'); t.w.feeds.extra = atom([warn('東京都', '気象庁', '注意報を解除します。', D + '11:05')]);
  await run(t.io, t.live); assert.equal(t.w.calls.filter(c => /extra_l\.xml$/.test(c.url)).length, 1);
  t.w.calls.length = 0; t.w.now = ms(D + '11:15'); t.w.feeds.extra = atom([warn('東京都', '気象庁', '注意報を解除します。', D + '11:14')]);
  await run(t.io, t.live); assert.equal(long(), 0, '1時間に1回まで');
});

test('地震：新しい地震の電文が出たときだけ地震情報の一覧を読み、震度5弱以上を投稿する', async () => {
  const t = await world({});
  const q = () => t.w.calls.filter(c => c.url.endsWith('/quake/data/list.json')).length;
  await run(t.io, t.live); assert.equal(q(), 1);
  t.w.calls.length = 0; t.w.now = ms(D + '09:05'); await run(t.io, t.live); assert.equal(q(), 0);
  t.w.feeds.eqvol = atom([entry('震源・震度に関する情報', '気象庁', '震源・震度情報', '２０日０９時１０分ころ、地震がありました。', D + '09:14')]);
  t.w.quakes = [quake('20261220091000', '震源・震度情報', D + '09:10', { anm: '能登半島沖', cod: '+37.5+137.2-10000/', mag: '6.1', maxi: '5+', int: [{ code: '17', maxi: '5+', city: [] }, { code: '16', maxi: '5-', city: [] }] })];
  t.w.calls.length = 0; t.w.now = ms(D + '09:16');
  const r = await run(t.io, t.live);
  assert.equal(q(), 1); assert.equal(r.posted.length, 1); assert.equal(r.posted[0].level, 4);
  const cap = t.w.posted[0].caption;
  assert.match(cap, /【地震情報】最大震度５強/); assert.match(cap, /震源：能登半島沖/); assert.match(cap, /震度５弱以上：富山県・石川県/); assert.match(cap, /12月20日（日）9時10分 ごろ発生/);
  t.w.calls.length = 0; t.w.now = ms(D + '09:21'); await run(t.io, t.live); assert.equal(q(), 1, '続報が出そろうまで、しばらくは毎回読む'); assert.equal(t.w.posted.length, 1);
});

test('津波：電文の本体から、どの県に何が出ているかを読んで載せる。本体で解除済みなら投稿しない', async () => {
  const T = entry('津波警報・注意報・予報a', '気象庁', '大津波警報・津波警報・津波注意報', '津波警報を津波注意報に切り替えました。', D + '09:10');
  let t = await world({}); await run(t.io, t.live);
  t.w.feeds.eqvol = atom([T]); t.w.details[T.id] = detail('津波警報・注意報・予報a', '通常', '発表', tsunamiBody([['岩手県', '津波注意報'], ['宮城県', '津波注意報'], ['福島県', '津波予報（若干の海面変動）'], ['青森県太平洋沿岸', '警報解除']]));
  t.w.now = ms(D + '09:12');
  let r = await run(t.io, t.live);
  assert.equal(r.posted.length, 1); assert.equal(r.posted[0].level, 3, '見出しの言い回しではなく、本体の内容で決める');
  assert.match(t.w.posted[0].caption, /【津波】津波注意報/); assert.match(t.w.posted[0].caption, /津波注意報：岩手県・宮城県/); assert.doesNotMatch(t.w.posted[0].caption, /津波警報：/);
  t = await world({}); await run(t.io, t.live);
  t.w.feeds.eqvol = atom([T]); t.w.details[T.id] = detail('津波警報・注意報・予報a', '通常', '発表', tsunamiBody([['岩手県', '津波注意報解除'], ['福島県', '津波予報（若干の海面変動）']]));
  t.w.now = ms(D + '09:12'); r = await run(t.io, t.live);
  assert.equal(t.w.posted.length, 0); assert.equal(r.skipped.filter(s => s.why === 'lifted-before-post').length, 1);
});

test('まとめの投稿：説明文に全部の地域が入る', async () => {
  const t = await world({}); await run(t.io, t.live);
  const prefs = ['青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '新潟県', '富山県', '石川県', '福井県', '鳥取県', '島根県', '山口県', '長崎県'];
  t.w.feeds.extra = atom(prefs.map((p, i) => warn(p, p.replace(/県$/, '') + '地方気象台', '海岸では、暴風や高波に警戒してください。', D + '09:' + (10 + i)))); t.w.now = ms(D + '09:25');
  const r = await run(t.io, t.live);
  assert.equal(r.posted.length, 1); assert.equal(t.w.posted.length, 1);
  const cap = t.w.posted[0].caption; for (const p of prefs) assert.ok(cap.includes('・' + p + '（暴風・高波）'), p);
  assert.match(cap, /【気象警報】14地域に新しく発表/); assert.ok([...cap].length <= 2200);
  assert.equal(t.w.rendered.at(-1).card.rows.length, 14);
});

test('設定：危険度の下限は3より下げられない。種別の除外は変えられる', async () => {
  const t = await world({}); await run(t.io, { ...t.live, MIN_LEVEL: '1', EXCLUDE_CATS: 'none' });
  t.w.feeds.extra = atom([warn('東京都', '気象庁', '東京地方では、強風に注意してください。', D + '09:10'), entry('地方海上警報', '函館地方気象台', '函館海上気象', '海上暴風警報　津軽海峡では、暴風に警戒してください。', D + '09:11')]); t.w.now = ms(D + '09:15');
  const r = await run(t.io, { ...t.live, MIN_LEVEL: '1', EXCLUDE_CATS: 'none' });
  assert.equal(r.posted.length, 1); assert.match(r.posted[0].title, /海上警報/);
});

test('Instagram に一時的につながらないときは、止めずに次の実行でもう一度試す', async () => {
  const t = await world({}); await run(t.io, t.live); t.w.feeds.extra = atom([A]); t.w.now = ms(D + '09:15');
  const real = t.io.fetch; t.io.fetch = async (u, o) => { if (String(u).includes('graph.instagram.com')) throw new Error('network down'); return real(u, o); };
  let r = await run(t.io, t.live); assert.equal(r.fatal, ''); assert.equal(r.errors.length, 1); assert.equal(t.w.posted.length, 0);
  t.io.fetch = real; t.w.now = ms(D + '09:20'); r = await run(t.io, t.live); assert.equal(t.w.posted.length, 1);
});

test('はじめての実行で気象庁が読めなければ、始めたことにしない', async () => {
  const t = await world({ extra: atom([warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '06:00')]) }, { feedFail: ['extra', 'eqvol', 'other'] });
  let r = await run(t.io, t.live); assert.equal(r.first, true); await assert.rejects(t.state('live'));
  t.w.feedFail = []; t.w.now = ms(D + '09:05'); r = await run(t.io, t.live); assert.equal(r.first, true); assert.equal(t.w.posted.length, 0);
  const b = warn('石川県', '金沢地方気象台', '能登では、引き続き高波に警戒してください。', D + '09:08'); t.w.feeds.extra = atom([warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '06:00'), b]);
  t.w.now = ms(D + '09:10'); r = await run(t.io, t.live); assert.equal(t.w.posted.length, 0, '前から出ている警報の続報は投稿しない');
});

// ---- 新しい方式の鍵（Meta の管理画面「API setup with Unified login」で発行。graph.facebook.com を使う） ----
const FB = 'EAATEST-SECRET-TOKEN-9876543210';
const fbWorld = async (igMore) => { const t = await world({}, { ig: { token: FB, facebook: true, ...(igMore || {}) } }); t.live = { ...t.live, IG_ACCESS_TOKEN: FB }; return t; };

test('新しい方式の鍵：graph.facebook.com で、決まった手順で投稿する', async () => {
  const t = await fbWorld(); await run(t.io, t.live); t.w.feeds.extra = atom([A]); t.w.now = ms(D + '09:15'); t.w.calls.length = 0;
  const r = await run(t.io, t.live);
  assert.equal(r.posted.length, 1, JSON.stringify(r)); assert.equal(r.fatal, '');
  const calls = t.w.calls.filter(c => /graph\./.test(c.url));
  assert.ok(calls.every(c => new URL(c.url).host === 'graph.facebook.com'), '入口は graph.facebook.com だけ');
  assert.deepEqual(calls.map(c => c.method + ' ' + new URL(c.url).pathname), ['GET /me/assigned_instagram_accounts', 'GET /17841400000000001/content_publishing_limit', 'GET /17841400000000001/media', 'POST /17841400000000001/media', 'GET /1001', 'POST /17841400000000001/media_publish', 'GET /M1001']);
  assert.ok(calls.every(c => c.auth === 'Bearer ' + FB && !c.url.includes(FB)));
  assert.match(t.w.posted[0].caption, /【気象警報】石川県/);
});

test('新しい方式の鍵：結びついたアカウントが複数あれば、投稿先の名前のものを選ぶ。なければ投稿しない', async () => {
  let t = await fbWorld({ accounts: [{ id: '111', username: 'my_private' }, { id: '17841400000000001', username: 'Hinan.Watch' }] });
  await run(t.io, t.live); t.w.feeds.extra = atom([A]); t.w.now = ms(D + '09:15');
  let r = await run(t.io, t.live); assert.equal(r.posted.length, 1); assert.ok(t.w.calls.some(c => c.url.includes('/17841400000000001/media_publish')));
  t = await fbWorld({ accounts: [{ id: '111', username: 'my_private' }, { id: '222', username: 'other_shop' }] });
  await run(t.io, t.live); t.w.feeds.extra = atom([A]); t.w.now = ms(D + '09:15');
  r = await run(t.io, t.live); assert.equal(t.w.posted.length, 0); assert.match(r.fatal, /別のアカウント（my_private、other_shop）/);
  assert.equal(t.w.calls.filter(c => c.method === 'POST' && /graph\./.test(c.url)).length, 0);
  t = await fbWorld({ accounts: [] }); await run(t.io, t.live); t.w.feeds.extra = atom([A]); t.w.now = ms(D + '09:15');
  r = await run(t.io, t.live); assert.match(r.fatal, /結びついたアカウントなし/);
});

test('新しい方式の鍵：名前が一覧に付いてこないときは、1件ずつ確かめる', async () => {
  const t = await fbWorld({ accounts: [{ id: '111', username: 'my_private' }, { id: '17841400000000001', username: 'hinan.watch' }], noUsernameField: true });
  await run(t.io, t.live); t.w.feeds.extra = atom([A]); t.w.now = ms(D + '09:15');
  const r = await run(t.io, t.live); assert.equal(r.posted.length, 1, JSON.stringify(r));
});

test('鍵の種類は先頭の文字で見分ける（IG_API で指定もできる）', async () => {
  const { flavorOf } = await import('../src/instagram.mjs');
  assert.equal(flavorOf('IGAAxxxx'), 'instagram'); assert.equal(flavorOf('EAAxxxx'), 'facebook'); assert.equal(flavorOf('EAAxxxx', 'instagram'), 'instagram'); assert.equal(flavorOf('IGAAxxxx', 'facebook'), 'facebook');
  const t = await world({}, { ig: { token: 'XYZ-TOKEN', facebook: false } }); t.live = { ...t.live, IG_ACCESS_TOKEN: 'XYZ-TOKEN', IG_API: 'instagram' };
  await run(t.io, t.live); t.w.feeds.extra = atom([A]); t.w.now = ms(D + '09:15');
  const r = await run(t.io, t.live); assert.equal(r.posted.length, 1, JSON.stringify(r));
});
