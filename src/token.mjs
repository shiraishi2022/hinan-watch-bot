// Instagram の鍵の期限を延ばす（週に1回動かす）。鍵は発行から60日で切れるので、切れる前に延ばしておく。
//
//   IG_ACCESS_TOKEN  いまの鍵（秘密）
//   SECRETS_PAT      あれば、延ばしたあとの新しい鍵を GitHub の Secrets に自動で入れ直す（秘密。なくても動く。IG で始まる以前の方式の鍵だけ）
//   RESET            'true' なら、手動で鍵を入れ直した直後として期限の数え直しをする
//
// 鍵そのものは、表示にも記録にも出さない。記録するのは「いつまで使えるか」だけ。
import path from 'node:path';
import { execFile } from 'node:child_process';
import { appendFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { client, IgError } from './instagram.mjs';
import { client as bsky } from './bluesky.mjs';
import { readJson, writeJson } from './state.mjs';
import { when } from './compose.mjs';

const DAY = 86400000;

/** Bluesky：ログインできるかだけを確かめる（アプリパスワードに期限はなく、延ばす処理は要らない） */
export async function checkBluesky(io, env) {
  const out = { fail: false, lines: [] };
  if (!env.BSKY_HANDLE || !env.BSKY_APP_PASSWORD) { out.lines.push('Bluesky のアカウント名（BSKY_HANDLE）かアプリパスワード（BSKY_APP_PASSWORD）がまだ入っていません。'); return out; }
  try { const me = await bsky(io, env.BSKY_HANDLE, env.BSKY_APP_PASSWORD, { service: env.BSKY_SERVICE }).login(); out.lines.push('Bluesky にログインできました（アカウント：' + me.username + '）。'); }
  catch (e) { out.fail = true; out.lines.push('Bluesky にログインできませんでした：' + e.message); }
  return out;
}

export async function refreshToken(io, env) {
  const now = io.now(), file = path.join(env.DATA_DIR || 'data', 'token.json'), token = env.IG_ACCESS_TOKEN;
  const out = { ok: true, lines: [], fail: false };
  if (!token) { out.lines.push('Instagram の鍵（IG_ACCESS_TOKEN）がまだ入っていません。'); return out; }
  const prev = (await readJson(file)) || {}, rec = { ...prev, checkedAt: now };
  if (env.RESET === 'true' || !prev.manualSince) rec.manualSince = now;
  const ig = client(io, token, { version: env.IG_API_VERSION, api: env.IG_API }), want = String(env.IG_EXPECTED_USERNAME || 'hinan.watch').toLowerCase();
  try {
    const me = await ig.account(want); rec.username = me.username;
    if (!me.id) { out.fail = true; out.lines.push('鍵は有効ですが、投稿先（' + want + '）とは別のアカウント（' + me.username + '）のものです。'); await writeJson(file, rec); return out; }
    out.lines.push('鍵は有効です（アカウント：' + me.username + '）。');
  } catch (e) {
    out.fail = true; out.lines.push(e instanceof IgError && e.auth ? '鍵が無効か、期限が切れています。鍵を作り直して IG_ACCESS_TOKEN に入れ直してください。' : '鍵を確かめられませんでした：' + e.message);
    return out;
  }
  if (ig.flavor === 'facebook') {   // 新しい方式の鍵：期限は管理画面の設定で決まる。ここでは期限を調べて知らせるだけ
    let ex = null; try { ex = await ig.expiry(); } catch (e) {}
    if (ex && ex.never) { rec.expiresAt = null; rec.never = true; rec.auto = true; out.lines.push('この鍵に期限はありません。'); }
    else if (ex && ex.expiresAt) {
      rec.expiresAt = ex.expiresAt; rec.never = false; rec.auto = false; const left = Math.floor((ex.expiresAt - now) / DAY);
      out.lines.push('この鍵は ' + when(ex.expiresAt) + ' まで使えます（残り約' + Math.max(0, left) + '日）。');
      if (left < 14) { out.fail = true; out.lines.push('期限が近づいています。Meta の開発者サイトで鍵を作り直して、IG_ACCESS_TOKEN に入れ直してください。'); }
    } else { delete rec.expiresAt; out.lines.push('この鍵の期限は確かめられませんでした。Meta の開発者サイトの設定画面で、期限の表示を確かめてください。'); }
    await writeJson(file, rec); return out;
  }
  let r;
  try { r = await ig.refresh(); }
  catch (e) { out.lines.push('今回は期限を延ばせませんでした（発行から24時間たっていない鍵は延ばせません）：' + e.message); await writeJson(file, rec); return out; }
  const until = now + r.expiresIn * 1000;
  if (r.token === token) { rec.expiresAt = until; rec.auto = true; out.lines.push('鍵の期限を ' + when(until) + ' まで延ばしました。'); }
  else if (env.SECRETS_PAT) {
    try { await io.setSecret('IG_ACCESS_TOKEN', r.token, env); rec.expiresAt = until; rec.auto = true; rec.manualSince = now; out.lines.push('新しい鍵に入れ替え、期限を ' + when(until) + ' まで延ばしました。'); }
    catch (e) { out.fail = true; out.lines.push('新しい鍵を GitHub に入れ直せませんでした（SECRETS_PAT の権限か期限を確かめてください）：' + String(e.message).split(r.token).join('***')); }
  } else {
    rec.auto = false; rec.expiresAt = rec.manualSince + 60 * DAY;   // 入れ直せないので、いまの鍵は発行から60日で切れる（入れた日から数えた、おそくともの見込み）
    const left = Math.floor((rec.expiresAt - now) / DAY);
    out.lines.push('期限を自動で延ばす設定（SECRETS_PAT）がないため、いまの鍵は ' + when(rec.expiresAt) + ' ごろまでに切れます（残り約' + Math.max(0, left) + '日）。');
    if (left < 14) { out.fail = true; out.lines.push('期限が近づいています。Meta の開発者サイトで鍵を作り直して IG_ACCESS_TOKEN に入れ直し、この処理を「RESET」にチェックを入れて手動で1回動かしてください。'); }
  }
  await writeJson(file, rec);
  return out;
}

// 新しい鍵を GitHub の Secrets に入れる。値は標準入力で渡す（コマンドの文字列や記録に残さない）
function setSecret(name, value, env) {
  return new Promise((ok, ng) => {
    const p = execFile('gh', ['secret', 'set', name, '--repo', env.GITHUB_REPOSITORY], { env: { ...process.env, GH_TOKEN: env.SECRETS_PAT } }, (err, so, se) => err ? ng(new Error(String(se || err.message).trim().split('\n').pop())) : ok());
    p.stdin.write(value); p.stdin.end();
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const io = { fetch: (u, o) => fetch(u, o), now: () => Date.now(), sleep: ms => new Promise(r => setTimeout(r, ms)), setSecret };
  let out;
  try { out = (process.env.POST_TO || 'bluesky').toLowerCase() === 'instagram' ? await refreshToken(io, process.env) : await checkBluesky(io, process.env); } catch (e) { out = { fail: true, lines: ['思いがけないエラー: ' + (e.message || e)] }; }
  const text = '## 投稿先の鍵の点検　' + when(Date.now()) + '\n\n' + out.lines.map(l => '- ' + l).join('\n') + '\n';
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, text).catch(() => {});
  process.exit(out.fail ? 1 : 0);
}
