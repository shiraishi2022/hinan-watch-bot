// 動作確認：画像づくりと、画像の置き場が、いま動いている場所（GitHub の実行環境など）で正しく働くかを確かめる。
// 状態は変えず、Instagram にも何も送らない。画像には「動作確認用の見本」の印が入る。
//   node src/selftest.mjs
import path from 'node:path';
import { readFile, appendFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { decide, plan, emptyState } from './decide.mjs';
import { compose } from './compose.mjs';
import { renderCards } from './render.mjs';
import { pushCards } from './host.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), env = process.env, out = path.join(env.OUT_DIR || 'out', 'cards');
const io = { fetch: (u, o) => fetch(u, o), now: () => Date.now(), sleep: ms => new Promise(r => setTimeout(r, ms)) };
const L = ['## 動作確認（画像づくりと、画像の置き場）', ''];
let fail = false;
try {
  // 見本にするのは、過去に実際にあった発表（2026年12月）。いま出ている情報ではない
  const { items } = JSON.parse(await readFile(path.join(here, '..', 'test', 'fixtures', 'real-2026-12.json'), 'utf8'));
  const jobs = [];
  for (const [name, ids] of [['selftest-quake', ['jmaq:20261218215508']], ['selftest-warning', ['jma:4go1gd']], ['selftest-digest', ['jma:dnj4iq', 'jma:131e5y5']]]) {
    const sel = items.filter(i => ids.includes(i.id)), now = Math.max(...sel.map(i => i.time)) + 4 * 60000, d = decide(sel, emptyState(now - 3600000), { now });
    for (const post of plan(d.cands, d.state, { now }).posts) jobs.push({ id: name, card: { ...compose(post).card, sample: '動作確認用の見本' } });
  }
  const imgs = await renderCards(jobs, out);
  for (const im of imgs) {
    const ok = im.check.fontOk && !im.check.over.length && im.bytes > 30000;
    if (!ok) fail = true;
    L.push('- 画像 ' + im.id + '：' + (ok ? '正しく作れました' : '問題があります') + '（' + Math.round(im.bytes / 1024) + ' KB、文字の形 ' + (im.check.fontOk ? '読み込めた' : '読み込めない') + (im.check.over.length ? '、はみ出し ' + im.check.over.join('・') : '') + '）');
  }
  if (env.GITHUB_REPOSITORY && !fail) {
    const r = await pushCards(io, imgs.map(im => ({ id: im.id, file: im.file })), env);
    L.push('', '画像を cards ブランチに置き、外から読めることを確かめました。', '');
    for (const im of imgs) L.push('- [' + im.id + '](' + r.urls[im.id] + ')');
  } else if (!env.GITHUB_REPOSITORY) L.push('', 'GitHub の上ではないため、画像の置き場は確かめていません（画像は ' + out + ' にあります）。');
} catch (e) { fail = true; L.push('', 'うまくいきませんでした：' + ((e && e.message) || e)); }
L.push('', fail ? '**結果：問題があります。**' : '**結果：問題ありません。**');
const text = L.join('\n') + '\n';
console.log(text);
if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, text).catch(() => {});
process.exit(fail ? 1 : 0);
