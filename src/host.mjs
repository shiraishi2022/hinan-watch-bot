// 投稿用の画像を、Instagram が取りに来られる公開の場所に置く。
// Instagram の API は画像そのものを受け取らず、「公開されている画像のアドレス」を渡す方式のため。
//
// 置き場所はこのリポジトリの cards ブランチ。毎回「今回の画像だけ」の1コミットに置き換えるので、
// 画像がたまってリポジトリが大きくなることはない（投稿が済めば、その画像はここには要らない）。
import { execFile } from 'node:child_process';
import path from 'node:path';

function git(args, input) {
  return new Promise((ok, ng) => {
    const who = { GIT_AUTHOR_NAME: 'hinan-watch-bot', GIT_AUTHOR_EMAIL: 'hinan-watch-bot@users.noreply.github.com', GIT_COMMITTER_NAME: 'hinan-watch-bot', GIT_COMMITTER_EMAIL: 'hinan-watch-bot@users.noreply.github.com' };
    const p = execFile('git', args, { env: { ...process.env, ...who }, maxBuffer: 1 << 20 }, (err, out, errOut) => err ? ng(new Error('git ' + args[0] + ': ' + String(errOut || err.message).trim().split('\n').pop())) : ok(String(out).trim()));
    if (input != null) { p.stdin.write(input); p.stdin.end(); }
  });
}

/**
 * @param files [{ id, file }]
 * @returns {{ sha, urls: { [id]: url } }}
 */
export async function pushCards(io, files, env) {
  const repo = env.GITHUB_REPOSITORY, branch = env.CARDS_BRANCH || 'cards';
  if (!repo) throw new Error('GITHUB_REPOSITORY がありません（GitHub の上で動かしてください）');
  let tree = '';
  for (const f of files) tree += '100644 blob ' + await git(['hash-object', '-w', f.file]) + '\t' + path.basename(f.file) + '\n';
  const treeSha = await git(['mktree'], tree);
  const sha = await git(['commit-tree', treeSha, '-m', '投稿用の画像（自動）']);
  await git(['push', '--force', '--quiet', 'origin', sha + ':refs/heads/' + branch]);
  const tpl = env.IMAGE_URL_TEMPLATE || 'https://raw.githubusercontent.com/{repo}/{sha}/{file}';
  const urls = {};
  for (const f of files) urls[f.id] = tpl.replace('{repo}', repo).replace('{sha}', sha).replace('{file}', encodeURIComponent(path.basename(f.file)));
  // 置いた画像が外から読めるようになるまで待つ（ふつうは数秒）
  for (const f of files) {
    let ok = false;
    for (let i = 0; i < 12 && !ok; i++) {
      try { const r = await io.fetch(urls[f.id], { method: 'GET', headers: { 'cache-control': 'no-cache' } }); ok = r.ok && /^image\/jpeg/i.test(r.headers.get('content-type') || ''); if (r.body && r.body.cancel) await r.body.cancel().catch(() => {}); } catch (e) {}
      if (!ok) await io.sleep(5000);
    }
    if (!ok) throw new Error('置いた画像が外から読めません: ' + urls[f.id]);
  }
  return { sha, urls };
}
