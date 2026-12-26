// 「いま出ている警報を投稿する」（利用者が頼んだときだけ、1回）を確かめる
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run } from '../src/main.mjs';
import { current, decide, emptyState } from '../src/decide.mjs';
import { Core } from '../src/site-core.mjs';
import { atom, warn, fakeIo, ms } from './helpers.mjs';

const D = '2026-12-20T', TOKEN = 'IGTEST-SECRET-TOKEN-0123456789';
const REAL = readFileSync(new URL('./fixtures/current-2026-12-20.xml', import.meta.url), 'utf8');   // 2026年12月20日 12時ごろに実際に出ていた警報（長野県・八重山地方・宮古島地方）

async function world(feeds) {
  const dir = await mkdtemp(path.join(tmpdir(), 'hw-cur-'));
  const w = { now: ms(D + '12:55'), feeds: { eqvol: atom([]), extra: atom([]), other: atom([]), ...feeds }, quakes: [], details: {} };
  w.ig = { token: TOKEN };
  const io = fakeIo(w);
  const env = { DATA_DIR: path.join(dir, 'data'), OUT_DIR: path.join(dir, 'out'), GITHUB_REPOSITORY: 'test/repo', POST_TO: 'instagram', IG_ACCESS_TOKEN: TOKEN, POST_ENABLED: 'true' };
  return { w, io, env };
}
const exists = f => access(f).then(() => true, () => false);

test('current：地域ごとに最新の発表を見て、危険度3以上のままのものだけを候補にする', () => {
  const now = ms(D + '13:05'), items = Core.parseAtom(REAL);
  const { state } = decide(items, emptyState(now), { now });   // 動かし始めた時点の状態（どれも「すでに出ているもの」）
  const r = current(items, state, { now });
  assert.deepEqual(r.cands.map(c => c.key).sort(), ['warn|八重山地方', 'warn|宮古島地方', 'warn|長野県']);
  assert.ok(r.cands.every(c => c.why === 'current' && c.level === 3));
  // 解除されたもの（最新の発表が危険度3未満）は出さない
  const lifted = Core.parseAtom(atom([warn('長野県', '長野地方気象台', '長野県では、大雪に注意してください。', D + '12:50')]));
  assert.deepEqual(current(items.concat(lifted), state, { now }).cands.map(c => c.key).sort(), ['warn|八重山地方', 'warn|宮古島地方']);
  // 古すぎるもの・この回の候補にあるものは出さない
  assert.equal(current(items, state, { now: now + 13 * 3600000 }).cands.length, 0);
  assert.deepEqual(current(items, state, { now, skip: ['warn|長野県'] }).cands.map(c => c.key).sort(), ['warn|八重山地方', 'warn|宮古島地方']);
});

test('頼まれたとき（request.json）だけ、いま出ている警報を1回投稿し、頼みのファイルを消す', async () => {
  const t = await world({ extra: REAL });
  let r = await run(t.io, t.env);                         // 本番の1回目：すでに出ているものとして記録するだけ
  assert.equal(r.first, true); assert.equal(r.posted.length, 0);
  t.w.now = ms(D + '13:00'); r = await run(t.io, t.env);  // 頼まれていなければ、何もしない
  assert.equal(r.posted.length, 0);

  await mkdir(t.env.DATA_DIR, { recursive: true });
  const req = path.join(t.env.DATA_DIR, 'request.json');
  await writeFile(req, JSON.stringify({ current: 'post' }));
  t.w.now = ms(D + '13:05'); r = await run(t.io, t.env);
  assert.equal(r.posted.length, 1);
  assert.equal(r.posted[0].title, '【気象警報】3地域に発表中');
  assert.equal(t.w.posted.length, 1);
  const cap = t.w.posted[0].caption;
  assert.match(cap, /・長野県（大雪） 12時19分/); assert.match(cap, /・八重山地方（高波） 10時58分/); assert.match(cap, /・宮古島地方（高波） 10時58分/);
  assert.match(cap, /in effect for 3 areas/); assert.doesNotMatch(cap, /新しく発表/);
  assert.equal(await exists(req), false);                 // 頼みは1回で消える

  t.w.now = ms(D + '13:10'); r = await run(t.io, t.env);  // 次の回は、同じものをもう一度出さない
  assert.equal(r.posted.length, 0);
  await writeFile(req, JSON.stringify({ current: 'post' }));
  t.w.now = ms(D + '13:15'); r = await run(t.io, t.env);  // もう一度頼まれても、投稿済みの発表は出さない
  assert.equal(r.posted.length, 0); assert.equal(r.current.found, 0);
  const log = (await readFile(path.join(t.env.DATA_DIR, 'log', '2026-12.jsonl'), 'utf8')).trim().split('\n').map(l => JSON.parse(l));
  assert.equal(log.filter(l => l.event === 'posted').length, 1);
  assert.equal(log.filter(l => l.event === 'request').length, 2);
});

test('いま出ている警報のあとに新しく出たものは、ふだんどおり「新しく発表」として扱う', async () => {
  const t = await world({ extra: REAL });
  await run(t.io, t.env);
  t.w.feeds.extra = atom([warn('石川県', '金沢地方気象台', '能登では、高波に警戒してください。', D + '13:02')]);
  t.w.now = ms(D + '13:05'); const r = await run(t.io, t.env);
  assert.equal(r.posted.length, 1); assert.match(r.posted[0].title, /【気象警報】石川県　高波/);
});

test('説明文のサイトの案内は https:// から書く（画像の中は短いまま）', async () => {
  const t = await world({ extra: REAL });
  await run(t.io, t.env);
  await writeFile(path.join(t.env.DATA_DIR, 'request.json'), JSON.stringify({ current: 'post' }));
  t.w.now = ms(D + '13:05'); await run(t.io, t.env);
  assert.match(t.w.posted[0].caption, /「ひなんウォッチ」https:\/\/saigai\.hinan\.org（プロフィールのリンクから開けます）/);
  assert.equal(t.w.rendered[0].card.url, 'saigai.hinan.org');
});

test('投稿番号は「投稿番号：」の見出しを付けて注意書きの最後に置き、説明文の最後はハッシュタグにする', async () => {
  const t = await world({ extra: REAL });
  await run(t.io, t.env);
  await writeFile(path.join(t.env.DATA_DIR, 'request.json'), JSON.stringify({ current: 'post' }));
  t.w.now = ms(D + '13:05'); const r = await run(t.io, t.env);
  const cap = t.w.posted[0].caption, id = r.posted[0].post;
  assert.match(cap, new RegExp('公式の「警戒レベル」そのものではありません。\\n投稿番号：' + id + '\\n\\nEN: '));
  assert.match(cap, /#ひなんウォッチ$/);
  assert.equal(cap.split(id).length, 2);   // 番号は1か所だけ
});
