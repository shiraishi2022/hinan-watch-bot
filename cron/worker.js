// ひなんウォッチ 自動投稿の「時計」（Cloudflare Worker）。
// GitHub の定期実行は遅れたり、とばされたり、始まらなかったりすることがあるため、
// Cloudflare の Cron Trigger で5分ごとに、GitHub の投稿処理（post.yml）を手動実行と同じ方法で動かす。
// 週に1回（月曜 3時19分ごろ・日本時間）は、鍵の点検（token.yml）も動かす。
//
// 必要な設定（Cloudflare のこの Worker の「設定」→「変数とシークレット」）
//   GITHUB_TOKEN  … GitHub のきめ細かい個人用アクセストークン。対象は hinan-watch-bot だけ、権限は「Actions：読み取りと書き込み」だけ。
// Cron Trigger：3,8,13,18,23,28,33,38,43,48,53,58 * * * *（世界標準時。0分ちょうどの混雑を避ける）
const REPO = 'shiraishi2022/hinan-watch-bot';

async function dispatch(env, workflow) {
  const r = await fetch('https://api.github.com/repos/' + REPO + '/actions/workflows/' + workflow + '/dispatches', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + env.GITHUB_TOKEN, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'hinan-watch-cron', 'content-type': 'application/json' },
    body: JSON.stringify({ ref: 'main' })
  });
  const exp = r.headers.get('github-authentication-token-expiration');   // 鍵の期限（GitHub が教えてくれるとき）
  if (!r.ok) {
    const text = (await r.text()).slice(0, 300);
    throw new Error(workflow + ' を動かせませんでした（HTTP ' + r.status + '）' + (r.status === 401 ? '：鍵が無効か期限切れです。' : r.status === 403 || r.status === 404 ? '：鍵の対象リポジトリか権限（Actions の書き込み）を確かめてください。' : '') + ' ' + text);
  }
  console.log(workflow + ' を動かしました' + (exp ? '（鍵の期限：' + exp + '）' : ''));
}

// 週1回の点検の時刻か（日曜 18時15〜19分・世界標準時 ＝ 月曜 3時15〜19分・日本時間）
const weekly = t => { const d = new Date(t); return d.getUTCDay() === 0 && d.getUTCHours() === 18 && d.getUTCMinutes() >= 15 && d.getUTCMinutes() < 20; };

export default {
  async scheduled(event, env, ctx) {
    if (!env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN が設定されていません');
    await dispatch(env, 'post.yml');
    if (weekly(event.scheduledTime)) await dispatch(env, 'token.yml');
  },
  // ブラウザで開いたときは説明だけを返す（ここからは何も動かさない）
  async fetch() {
    return new Response('ひなんウォッチ 自動投稿の時計です。5分ごとに GitHub の投稿処理を動かします。', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
};
