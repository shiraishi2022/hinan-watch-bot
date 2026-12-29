// ひなんウォッチ 自動投稿：1回分の実行。
//   読む（気象庁）→ 決める → 電文本体で確かめる → 画像を作る → 投稿する（または試運転として記録だけする）→ 状態を保存
//
// 動かし方（設定はすべて環境変数。GitHub では Secrets と Variables から渡す）
//   POST_TO               投稿先。bluesky（既定）か instagram
//   BSKY_HANDLE           Bluesky のアカウント名（例：xxxx.bsky.social）
//   BSKY_APP_PASSWORD     Bluesky のアプリパスワード（秘密）。どちらかがなければ試運転になる
//   IG_ACCESS_TOKEN       Instagram の鍵（秘密。POST_TO=instagram のときだけ使う）。なければ試運転になる
//   POST_ENABLED          'true' のときだけ実際に投稿する。それ以外は試運転（画像と説明文を作るだけ）
//   IG_EXPECTED_USERNAME  投稿先のアカウント名（既定 hinan.watch）。鍵が別のアカウントのものなら投稿しない
//   IG_API                鍵の種類（facebook / instagram）。省略すると鍵の先頭の文字で見分ける
//   OVERSEAS              'false' なら海外の分は投稿しない（既定は投稿する。Bluesky のときだけ）。OVERSEAS_MAX_PER_DAY で24時間の上限（既定60）
//   MIN_LEVEL / EXCLUDE_CATS / MAX_PER_DAY / MAX_PER_RUN / MAX_AGE_MIN   投稿の絞り方（省略すると既定値）
//   DATA_DIR / OUT_DIR    状態・記録の置き場所（既定 data）、画像の書き出し先（既定 out）
//   RECORD                'true' なら、検証用の記録（発表の控え・実行ごとの記録・1時間ごとの状態）も残す（src/record.mjs）
//   ARCHIVE_DIR           検証用の記録の置き場所（既定 archive-new）。tools/archive-branch.sh が archive-年-月 ブランチに足す
//   POST_CURRENT          'true' なら、いま出ている警報なども改めて投稿する（1回だけ）。
//                         GitHub では data ブランチに request.json（{"current":"post"}）を置くと、次の実行で1回だけ行い、そのファイルを消す
import path from 'node:path';
import { writeFile, appendFile, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { decide, current, plan, commit, reject, DEFAULTS } from './decide.mjs';
import { compose, when } from './compose.mjs';
import { composeEn, composeOverseas } from './compose-en.mjs';
import { loadOverseas, decideOverseas, commitOverseas, emptyOv, OV } from './overseas.mjs';
import { PROFILE, PROFILE_VERSION } from './profile.mjs';
import { loadFeeds, loadQuakes, verify, parseTsunami } from './jma.mjs';
import { client, postImage, IgError } from './instagram.mjs';
import { client as bsky } from './bluesky.mjs';
import { loadState, saveState, appendLog, readJson } from './state.mjs';
import { record, writeRun, jst } from './record.mjs';

const MIN = 60000, HOUR = 3600000;
const WHY = { followup: '続報（内容が変わらないため）', 'too-old': '発表から時間がたちすぎたため', drill: '訓練・試験の電文のため', cancelled: '取り消されたため', 'lifted-before-post': '投稿の前に解除されたため', 'no-detail': '電文の本体を確かめられないため', 'before-start': '動かし始める前の発表のため', already: 'すでに投稿済みのため' };

function readCfg(env) {
  const num = (k, d) => (env[k] != null && env[k] !== '' && Number.isFinite(+env[k])) ? +env[k] : d;
  return {
    minLevel: Math.min(5, Math.max(3, num('MIN_LEVEL', DEFAULTS.minLevel))),   // 2以下（注意報など）は件数が多すぎるので、下げられないようにしている
    excludeCats: env.EXCLUDE_CATS != null && env.EXCLUDE_CATS !== '' ? env.EXCLUDE_CATS.split(',').map(s => s.trim()).filter(s => s && s !== 'none') : DEFAULTS.excludeCats,
    maxPerDay: Math.min(45, Math.max(1, num('MAX_PER_DAY', DEFAULTS.maxPerDay))),
    maxPerRun: Math.min(10, Math.max(1, num('MAX_PER_RUN', DEFAULTS.maxPerRun))),
    maxAgeMin: Math.min(720, Math.max(15, num('MAX_AGE_MIN', DEFAULTS.maxAgeMin)))
  };
}
const targetOf = env => { const t = String(env.POST_TO || 'bluesky').toLowerCase(); if (t !== 'bluesky' && t !== 'instagram') throw new Error('POST_TO は bluesky か instagram にしてください'); return t; };
const core = st => { const { lastRunAt, ...rest } = st; return JSON.stringify(rest); };
const titleOf = j => j.title || j.caption.split('\n')[0];
const areaOfKey = k => k === 'tsunami' ? '津波' : k.split('|').pop();

/**
 * 1回分の実行。投稿の処理（runOnce）のあとに、RECORD=true なら検証用の記録を残す。
 * 記録に失敗しても投稿の結果は変えない（注意として残すだけ）。
 */
export async function run(io, env) {
  const t0 = io.now(), ctx = {}, rec = env.RECORD === 'true', dataDir = env.DATA_DIR || 'data', adir = env.ARCHIVE_DIR || 'archive-new';
  let rep;
  try { rep = await runOnce(io, env, ctx); }
  catch (e) {
    if (rec) await writeRun(adir, t0, { at: jst(t0), run: env.GITHUB_RUN_ID || null, trigger: env.GITHUB_EVENT_NAME || null, fatal: true, error: String((e && e.message) || e).slice(0, 300) }).catch(() => {});
    throw e;
  }
  if (!rec) return rep;
  try { if (ctx.feeds) rep.record = await record(io, dataDir, adir, ctx.feeds, t0); }
  catch (e) { rep.warnings.push('検証用の記録を残せませんでした（' + ((e && e.message) || e) + '）'); }
  const r = rep.record || {};
  try {
    await writeRun(adir, t0, {
      at: jst(t0), run: env.GITHUB_RUN_ID || null, trigger: env.GITHUB_EVENT_NAME || null, mode: rep.mode, sec: Math.round((io.now() - t0) / 1000),
      read: rep.read, entries: ctx.feeds ? ctx.feeds.items.length : 0, feedErrors: ctx.feeds ? ctx.feeds.errors.length : 0,
      posted: rep.posted.length, would: rep.would.length, skipped: rep.skipped.length, held: rep.held.length,
      errors: rep.errors.length, fatal: !!rep.fatal, warnings: rep.warnings.length,
      archived: r.archived == null ? null : r.archived, quakes: r.quakes == null ? null : r.quakes, bodies: r.bodies || null, snapshots: r.snapshots || [], long: r.long || [], problems: r.problems || [],
      ...(rep.errors.length || rep.fatal ? { error: [rep.fatal].concat(rep.errors).filter(Boolean).join(' / ').slice(0, 300) } : {})
    });
  } catch (e) { rep.warnings.push('実行の記録を残せませんでした（' + ((e && e.message) || e) + '）'); }
  return rep;
}

async function runOnce(io, env, ctx) {
  const now = io.now(), cfg = readCfg(env);
  const target = targetOf(env), bs = target === 'bluesky', site = bs ? 'Bluesky' : 'Instagram';
  const hasKey = bs ? !!(env.BSKY_HANDLE && env.BSKY_APP_PASSWORD) : !!env.IG_ACCESS_TOKEN, live = env.POST_ENABLED === 'true' && hasKey, mode = live ? 'live' : 'dry';
  const dataDir = env.DATA_DIR || 'data', outDir = env.OUT_DIR || 'out';
  const rep = { mode, site, first: false, read: [], posted: [], would: [], skipped: [], held: [], errors: [], warnings: [], fatal: '' };
  if (env.POST_ENABLED === 'true' && !hasKey) rep.warnings.push('POST_ENABLED は true ですが、' + (bs ? 'Bluesky のアカウント名（BSKY_HANDLE）かアプリパスワード（BSKY_APP_PASSWORD）' : 'Instagram の鍵（IG_ACCESS_TOKEN）') + 'がありません。試運転として動かしました。');

  let { state, first } = await loadState(dataDir, mode, now);
  rep.first = first;
  const before = core(state), log = e => appendLog(dataDir, io.now(), { mode, ...e });

  // 1. 読む
  const feeds = ctx.feeds = await loadFeeds(io, state, first);
  rep.read = feeds.used; rep.errors.push(...feeds.errors.map(e => '気象庁のフィードが読めませんでした（' + e + '）'));
  if (first && !feeds.used.length) { rep.warnings.push('はじめての実行で気象庁が読めなかったため、次の実行であらためて始めます。'); return rep; }   // いま出ている情報を把握できないまま始めない
  let items = feeds.items;
  if (first || feeds.eqStamp > (state.eqStamp || 0) || now < (state.quakeUntil || 0)) {
    try {
      items = items.concat(await loadQuakes(io)); rep.read.push('quake');
      if (feeds.eqStamp > (state.eqStamp || 0)) { state.eqStamp = feeds.eqStamp; state.quakeUntil = now + 20 * MIN; }   // 続報が出そろうまで、しばらく毎回読む
    } catch (e) { rep.errors.push('気象庁の地震情報一覧が読めませんでした（' + (e.message || e) + '）'); }
  }

  // 2. 決める
  const d = decide(items, state, { now, cfg });
  state = d.state;
  for (const n of d.notes) {
    if (n.why === 'before-start' || n.time < state.since) continue;   // 動かし始める前の発表についての判断は、記録に残さない
    rep.skipped.push(n);
    await log({ event: 'skip', why: n.why, item: n.id, level: n.level, kind: n.kind, area: n.area, issued: n.time });
  }
  if (d.deferred.length) state.quakeUntil = Math.max(state.quakeUntil || 0, now + 20 * MIN);

  // 2b. 頼まれたときだけ：いま出ている警報なども改めて候補にする（1回だけ）
  const reqFile = path.join(dataDir, 'request.json'), req = await readJson(reqFile);
  if ((req && req.current === 'post') || env.POST_CURRENT === 'true') {
    const cur = current(items, state, { now, cfg, skip: d.cands.map(c => c.key) });
    d.cands.push(...cur.cands);
    rep.current = { found: cur.cands.length, areas: cur.cands.map(c => areaOfKey(c.key)), skipped: cur.notes };
    await rm(reqFile, { force: true });
    await log({ event: 'request', what: 'current', found: cur.cands.length, areas: rep.current.areas });
  }

  // 3. 電文の本体で確かめる（訓練・試験でないこと、取り消されていないこと）
  const ok = [], extra = new Map();
  for (const c of d.cands) {
    try {
      const v = await verify(io, c.item);
      if (!v.ok) { reject(state, c, v.why); rep.skipped.push({ id: c.item.id, why: v.why, level: c.level, kind: c.item.kind, time: c.item.time }); await log({ event: 'skip', why: v.why, item: c.item.id, level: c.level, kind: c.item.kind, issued: c.item.time }); continue; }
      if (c.item.cat === 'tsunami' && v.xml) {   // 津波は、電文本体の「どの予報区に何が出ているか」で危険度を決め直す（見出しの言い回しより確か）
        const prefSev = parseTsunami(v.xml), top = Math.max(0, ...Object.values(prefSev));
        if (Object.keys(prefSev).length) {
          if (top < cfg.minLevel) { reject(state, c, 'lifted-before-post'); delete state.ep[c.key]; rep.skipped.push({ id: c.item.id, why: 'lifted-before-post', level: top, kind: c.item.kind, time: c.item.time }); await log({ event: 'skip', why: 'lifted-before-post', item: c.item.id, level: top, kind: c.item.kind, issued: c.item.time }); continue; }
          c.level = top; c.ep = { ...c.ep, level: top, max: Math.max(top, c.ep.max) };
          extra.set(c.key, { tsunami: { prefSev } });
        }
      }
      ok.push(c);
    } catch (e) { rep.held.push({ id: c.item.id, why: '電文の本体が読めなかったため、次の実行でもう一度確かめます' }); }
  }

  // 4. 投稿の単位にまとめ、Instagram 側の状況を確かめる
  let ig = null, me = null, quotaLeft = null;
  try {
    if (live && ok.length && bs) {
      ig = bsky(io, env.BSKY_HANDLE, env.BSKY_APP_PASSWORD, { service: env.BSKY_SERVICE });
      me = await ig.login();
      try { if (await ig.markBot(me.id)) await log({ event: 'profile', what: 'bot-label' }); } catch (e) { rep.warnings.push('プロフィールに自動投稿の印を付けられませんでした（' + e.message + '）。'); }
    } else if (live && ok.length) {
      ig = client(io, env.IG_ACCESS_TOKEN, { version: env.IG_API_VERSION, api: env.IG_API });
      const want = String(env.IG_EXPECTED_USERNAME || 'hinan.watch').toLowerCase();
      me = await ig.account(want);
      if (!me.id) throw new IgError('鍵が、投稿先（' + want + '）とは別のアカウント（' + me.username + '）のものです。投稿しません。', { config: true });
      try { const lim = await ig.limit(me.id); quotaLeft = Math.max(0, Math.min(lim.total, 50) - lim.used - 2); }   // 50件を上限とみなし、余裕を2件残す
      catch (e) { if (e.auth) throw e; rep.warnings.push('Instagram 側の残り回数を確かめられませんでした（' + e.message + '）。このプログラムの上限だけで判断します。'); }
    }
    const p = plan(ok, state, { now, cfg, quotaLeft });
    for (const h of p.held) rep.held.push({ id: h.cands.map(c => c.item.id).join(','), why: '投稿数の上限のため、次の実行に回します' });
    let jobs = p.posts.map(post => ({ post, ...(bs ? composeEn : compose)(post, extra.get(post.cands[0].key)) }));   // Bluesky は英語

    if (live && jobs.length) {   // 二重投稿の防止：最近の投稿の説明文に同じ番号があれば、投稿済みとして扱う
      let caps = []; const keep = [];
      try { caps = await ig.recent(me.id, 60); } catch (e) { if (e.auth) throw e; rep.warnings.push('最近の投稿を確かめられませんでした（' + e.message + '）。'); }
      for (const j of jobs) {
        if (caps.some(c => c.includes(j.id))) { for (const c of j.post.cands) commit(state, c, now, { dup: true }); rep.skipped.push({ id: j.id, why: 'already' }); await log({ event: 'skip', why: 'already', post: j.id }); }
        else keep.push(j);
      }
      jobs = keep;
    }

    // 5. 画像を作る
    if (jobs.length) {
      const imgs = await io.render(jobs.map(j => ({ id: j.id, card: j.card })), path.join(outDir, 'cards'));
      for (const j of jobs) {
        const im = imgs.find(x => x.id === j.id); j.file = im.file; j.bytes = im.bytes;
        if (im.check && im.check.over && im.check.over.length) rep.warnings.push('画像の文字が枠からはみ出しています（' + j.id + '：' + im.check.over.join('・') + '）');
        if (im.check && im.check.fontOk === false) {   // 文字が□になった画像を投稿しないよう、本番ではここでやめる
          if (live) throw new Error('画像に使う文字の形（フォント）を読み込めませんでした。文字が正しく出ないおそれがあるため、投稿をやめました。');
          rep.warnings.push('画像に使う文字の形（フォント）を読み込めませんでした。文字が正しく出ていないかもしれません（' + j.id + '）');
        }
        if (j.bytes > 8 * 1024 * 1024) throw new Error('画像が大きすぎます（' + j.id + '）');
        await writeFile(path.join(outDir, 'cards', j.id + '.txt'), (bs ? j.short : j.caption) + '\n\n--- 画像の代替テキスト ---\n' + (bs ? j.shortAlt : j.alt) + '\n');
      }
    }

    // 6. 投稿する（試運転では、画像と説明文を作ったことを記録するだけ）
    let urls = {};
    if (jobs.length && ((live && !bs) || (!live && env.GITHUB_REPOSITORY && env.PREVIEW_PUSH !== 'false'))) {
      try { urls = (await io.push(io, jobs.map(j => ({ id: j.id, file: j.file })), env)).urls; }
      catch (e) { if (live) throw e; rep.warnings.push('見本の画像を置けませんでした（' + e.message + '）'); }
    }
    for (const j of jobs) {
      const first0 = j.post.cands[0], issued = Math.max(...j.post.cands.map(c => c.item.time));
      const base = { post: j.id, title: titleOf(j), level: j.post.level, type: j.post.type, items: j.post.cands.flatMap(c => c.ids), areas: j.post.cands.map(c => c.key), issued, why: first0.why };
      if (!live) {
        for (const c of j.post.cands) commit(state, c, now, { dry: true });
        state.posts.push(io.now());
        rep.would.push({ ...base, image: urls[j.id] || j.file });
        await log({ event: 'would-post', ...base, delayMin: Math.round((io.now() - issued) / MIN) });
        continue;
      }
      try {
        const r = bs ? await ig.post(me.id, { text: j.short, file: j.file, alt: j.shortAlt, lang: 'en', link: j.link }) : await postImage(io, ig, me.id, { url: urls[j.id], caption: j.caption, alt: j.alt });
        for (const c of j.post.cands) commit(state, c, now, { media: r.media });
        state.posts.push(io.now());
        await saveState(dataDir, mode, state);   // 1件ごとに保存（途中で止まっても二重に投稿しないように）
        rep.posted.push({ ...base, media: r.media, permalink: r.permalink });
        await log({ event: 'posted', ...base, media: r.media, permalink: r.permalink, delayMin: Math.round((io.now() - issued) / MIN) });
      } catch (e) {
        await log({ event: 'error', post: j.id, title: base.title, message: e.message });
        if (e instanceof IgError && (e.auth || e.limited || e.config)) throw e;   // 鍵・上限の問題は、続けても同じなのでここでやめる
        rep.errors.push('投稿できませんでした（' + base.title + '）：' + e.message + '　次の実行でもう一度試します。');
      }
    }
  } catch (e) {
    if (e instanceof IgError && e.auth) rep.fatal = (bs ? 'Bluesky にログインできませんでした。アカウント名（BSKY_HANDLE）を確かめ、アプリパスワードを作り直して BSKY_APP_PASSWORD に入れ直してください。（' : 'Instagram の鍵が無効か、期限が切れています。鍵を作り直して IG_ACCESS_TOKEN に入れ直してください。（') + e.message + '）';
    else if (e instanceof IgError && e.limited) rep.errors.push(site + ' 側の回数の上限に達しました。次の実行でもう一度試します。（' + e.message + '）');
    else if (e instanceof IgError && e.network) rep.errors.push(e.message + '　次の実行でもう一度試します。');
    else rep.fatal = e.message || String(e);
  }

  // 6b. Bluesky だけ：プロフィールを英語にする（内容を変えたときに1回だけ。あとから手で直したものは上書きしない）
  if (bs && live && !rep.fatal && state.profileV !== PROFILE_VERSION) {
    try {
      if (!ig) { ig = bsky(io, env.BSKY_HANDLE, env.BSKY_APP_PASSWORD, { service: env.BSKY_SERVICE }); me = await ig.login(); }
      if (await ig.setProfile(me.id, PROFILE)) await log({ event: 'profile', what: 'text', version: PROFILE_VERSION });
      state.profileV = PROFILE_VERSION;
    } catch (e) { rep.warnings.push('プロフィールを書き換えられませんでした（' + e.message + '）。次の実行でもう一度試します。'); if (!me) ig = null; }
  }

  // 6c. Bluesky だけ：海外の警報級以上。国内の投稿が済んでから行い、失敗しても国内の投稿には影響させない
  if (bs && env.OVERSEAS !== 'false' && !rep.fatal) {
    try {
      const read = await loadOverseas(io, dataDir), t = io.now(), perDay = Math.min(150, Math.max(1, +env.OVERSEAS_MAX_PER_DAY || OV.maxPerDay)), d = decideOverseas(read, state.ov || emptyOv(), { now: t, minLevel: cfg.minLevel, perDay });
      state.ov = d.ov; rep.overseas = { read: read.ok, items: read.items.filter(i => i.sev >= cfg.minLevel).length, waiting: d.waiting };
      for (const e of read.errors) rep.warnings.push('海外の配信が読めませんでした（' + e + '）');
      for (const p of d.held) rep.held.push({ id: p.items[0].key, why: '海外：投稿数の上限のため、次の実行に回します' });
      let jobs = d.posts.map(post => ({ post, ...composeOverseas(post, t) }));
      if (jobs.length && live) {
        if (!ig) { ig = bsky(io, env.BSKY_HANDLE, env.BSKY_APP_PASSWORD, { service: env.BSKY_SERVICE }); me = await ig.login(); }
        const caps = await ig.recent(me.id, 60); jobs = jobs.filter(j => { if (!caps.some(c => c.includes(j.id))) return true; commitOverseas(state.ov, j.post, t); return false; });
      }
      if (jobs.length) {
        const imgs = await io.render(jobs.map(j => ({ id: j.id, card: j.card })), path.join(outDir, 'cards'));
        for (const j of jobs) {
          const im = imgs.find(x => x.id === j.id), base = { post: j.id, title: j.title, level: j.post.level, type: 'overseas-' + j.post.type, areas: j.post.items.map(i => i.key) };
          if (im.check && im.check.fontOk === false) { if (live) throw new Error('画像に使う文字の形を読み込めませんでした'); rep.warnings.push('画像に使う文字の形を読み込めませんでした（' + j.id + '）'); }
          if (im.check && im.check.over && im.check.over.length) rep.warnings.push('画像の文字が枠からはみ出しています（' + j.id + '：' + im.check.over.join('・') + '）');
          await writeFile(path.join(outDir, 'cards', j.id + '.txt'), j.short + '\n\n--- 画像の代替テキスト ---\n' + j.shortAlt + '\n');
          if (live) {
            const r = await ig.post(me.id, { text: j.short, file: im.file, alt: j.shortAlt, lang: 'en', link: j.link });
            commitOverseas(state.ov, j.post, t); await saveState(dataDir, mode, state); rep.posted.push({ ...base, media: r.media, permalink: r.permalink }); await log({ event: 'posted', ...base, media: r.media, permalink: r.permalink });
          } else { commitOverseas(state.ov, j.post, t); rep.would.push({ ...base, image: im.file }); await log({ event: 'would-post', ...base }); }
        }
      }
    } catch (e) { rep.errors.push('海外の分を投稿できませんでした：' + ((e && e.message) || e) + '　次の実行でもう一度試します。'); }
  }

  // 7. 保存（内容が変わったとき、または1時間に1回）
  const tok = await readJson(path.join(dataDir, 'token.json'));
  if (live && tok && tok.expiresAt && tok.expiresAt - now < 10 * 24 * HOUR) rep.warnings.push('Instagram の鍵の期限が近づいています（' + when(tok.expiresAt) + ' まで）。');
  if (rep.fatal) { rep.notify = now - (state.failAt || 0) > 6 * HOUR; if (rep.notify) state.failAt = now; } else if (state.failAt) delete state.failAt;
  if (core(state) !== before || first || now - (state.lastRunAt || 0) >= 60 * MIN) { state.lastRunAt = now; await saveState(dataDir, mode, state); }
  return rep;
}

/** 実行の結果を、人が読めるまとめにする（GitHub の実行結果のページに出る） */
export function summary(rep, now) {
  const L = [];
  L.push('## ひなんウォッチ 自動投稿　' + when(now));
  L.push(rep.mode === 'live' ? '**本番**（' + (rep.site || '') + ' に投稿します）' : '**試運転**（投稿はしません。画像と説明文を作るだけです）');
  if (rep.first) L.push('', 'はじめての実行です。いま出ている情報は「すでに出ているもの」として記録し、このあと新しく出たものから対象にします。');
  if (rep.current) L.push('', '頼まれたとおり、いま出ている警報なども投稿の対象にしました（' + (rep.current.found ? rep.current.found + '件：' + rep.current.areas.join('・') : '対象はありませんでした') + '）。');
  if (rep.fatal) L.push('', '### 止まりました', rep.fatal);
  const sec = (title, arr, f) => { if (arr.length) L.push('', '### ' + title, ...arr.map(f)); };
  sec('投稿しました', rep.posted, p => '- 危険度' + p.level + '　' + p.title + (p.permalink ? '　' + p.permalink : ''));
  sec('投稿する内容（試運転）', rep.would, p => '- 危険度' + p.level + '　' + p.title + (/^https?:/.test(p.image) ? '　[画像](' + p.image + ')' : ''));
  sec('次の実行に回したもの', rep.held, h => '- ' + h.why + '（' + h.id + '）');
  const by = {}; for (const s of rep.skipped) by[s.why] = (by[s.why] || 0) + 1;
  sec('見送ったもの', Object.entries(by), e => '- ' + (WHY[e[0]] || e[0]) + '：' + e[1] + '件');
  sec('注意', rep.warnings, w => '- ' + w);
  sec('うまくいかなかったこと', rep.errors, w => '- ' + w);
  if (!rep.posted.length && !rep.would.length && !rep.fatal) L.push('', '新しく投稿するものはありませんでした。');
  if (rep.overseas) L.push('', '海外：警報級以上 ' + rep.overseas.items + '件が発表中（読めた配信：' + rep.overseas.read.join('、') + '）' + (rep.overseas.waiting ? '。新しい ' + rep.overseas.waiting + '件は、次のまとめで投稿します' : ''));
  L.push('', '読んだもの：' + (rep.read.join('、') || 'なし'));
  if (rep.record) { const r = rep.record, b = r.bodies || {}; L.push('', '検証用の記録：発表の控え ' + r.archived + '件、電文本体 ' + (b.saved || 0) + '件（次に回したもの ' + (b.pending || 0) + '件）' + (r.snapshots.length ? '、状態 ' + r.snapshots.map(a => a.slice(5, 13).replace('T', ' ') + '時').join('・') : '') + (r.problems.length ? '（' + r.problems.join('、') + '）' : '')); }
  return L.join('\n') + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { renderCards } = await import('./render.mjs'), { pushCards } = await import('./host.mjs');
  const io = { fetch: (u, o) => fetch(u, o), now: () => Date.now(), sleep: ms => new Promise(r => setTimeout(r, ms)), render: renderCards, push: pushCards };
  let rep;
  try { rep = await run(io, process.env); }
  catch (e) { rep = { mode: '?', read: [], posted: [], would: [], skipped: [], held: [], errors: [], warnings: [], fatal: '思いがけないエラー: ' + ((e && e.stack) || e), notify: true }; }
  const text = summary(rep, Date.now());
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, text).catch(() => {});
  await mkdir(process.env.OUT_DIR || 'out', { recursive: true }).catch(() => {});
  await writeFile(path.join(process.env.OUT_DIR || 'out', 'report.json'), JSON.stringify(rep, null, 1)).catch(() => {});
  // 止まったときは失敗として終える（GitHub からメールで知らせが届く）。同じ原因で何度も届かないよう、6時間に1回だけ
  process.exit(rep.fatal && rep.notify ? 1 : 0);
}
