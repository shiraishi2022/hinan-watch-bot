// 投稿用の画像（JPEG）を作る。Chrome で card.html を開き、文字を入れて画面を写し取る。
// 画像に入れる文字はこのプログラムが組み立てたものだけで、外のページは開かない。
import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const FONT_DIR = path.dirname(require.resolve('@fontsource-variable/noto-sans-jp/package.json'));
const EMOJI_DIR = path.dirname(require.resolve('@fontsource/noto-color-emoji/package.json'));   // 国旗
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2' };

// card.html と文字の形（フォント）だけを配る、この実行の間だけの小さなサーバー（外からはつながらない 127.0.0.1）
function serve() {
  const srv = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://x').pathname;
      let file;
      if (u === '/' || u === '/card.html') file = path.join(HERE, 'card.html');
      else if (u.startsWith('/font/')) { file = path.normalize(path.join(FONT_DIR, u.slice(6))); if (!file.startsWith(FONT_DIR + path.sep)) throw new Error('bad path'); }
      else if (u.startsWith('/emoji/')) { file = path.normalize(path.join(EMOJI_DIR, u.slice(7))); if (!file.startsWith(EMOJI_DIR + path.sep)) throw new Error('bad path'); }
      else throw new Error('not found');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(body);
    } catch (e) { res.writeHead(404); res.end(); }
  });
  return new Promise((ok, ng) => { srv.once('error', ng); srv.listen(0, '127.0.0.1', () => ok(srv)); });
}

function chromePath() {
  const list = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium-browser', '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'];
  return list.find(p => p && existsSync(p)) || null;
}

/**
 * @param jobs   [{ id, card }]  compose() の結果
 * @param outDir 画像を書き出すフォルダ
 * @returns [{ id, file, bytes, check }]
 */
export async function renderCards(jobs, outDir) {
  if (!jobs.length) return [];
  const { chromium } = await import('playwright-core');
  const exe = chromePath();   // 見つからなければ、playwright が入れた Chromium を使う（npx playwright-core install chromium）
  await mkdir(outDir, { recursive: true });
  const srv = await serve(), port = srv.address().port;
  let browser;
  try { browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox', '--disable-gpu', '--font-render-hinting=none'] }); }
  catch (e) { await new Promise(r => srv.close(r)); throw new Error('画像を作るための Chrome を起動できませんでした（CHROME_PATH で場所を指定できます）: ' + String(e.message).split('\n')[0]); }
  const out = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1, locale: 'ja-JP', javaScriptEnabled: true });
    // このページから外へは出さない（カードと文字の形以外の通信はすべて止める）
    await ctx.route('**/*', r => (r.request().url().startsWith('http://127.0.0.1:' + port + '/') ? r.continue() : r.abort()));
    const page = await ctx.newPage();
    await page.goto('http://127.0.0.1:' + port + '/card.html', { waitUntil: 'load' });
    for (const job of jobs) {
      const check = await page.evaluate(m => window.render(m), job.card);
      let buf;
      for (const quality of [92, 82, 70]) {   // Bluesky の上限（100万バイト）を超えるときだけ、画質を少し下げる
        buf = await page.screenshot({ type: 'jpeg', quality, clip: { x: 0, y: 0, width: 1080, height: 1350 } });
        if (buf.length <= 950000) break;
      }
      const file = path.join(outDir, job.id + '.jpg');
      await writeFile(file, buf);
      out.push({ id: job.id, file, bytes: buf.length, check });
    }
  } finally { await browser.close().catch(() => {}); await new Promise(r => srv.close(r)); }
  return out;
}
