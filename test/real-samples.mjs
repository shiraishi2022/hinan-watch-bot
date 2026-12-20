// 実際の発表（2026年12月）から、投稿の見本を作る。  node test/real-samples.mjs [出力フォルダ]
import path from 'node:path';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { decide, plan, emptyState } from '../src/decide.mjs';
import { compose } from '../src/compose.mjs';
import { renderCards } from '../src/render.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), out = path.resolve(process.argv[2] || 'out/real');
const { items } = JSON.parse(await readFile(path.join(here, 'fixtures', 'real-2026-12.json'), 'utf8'));
const jobs = [], caps = [];
// それぞれの発表の数分後に動いたものとして作る
for (const [name, ids] of [['quake', ['jmaq:20261218215508']], ['advisory', ['jmaq:x9p9u0']], ['warning', ['jma:4go1gd']], ['digest', ['jma:dnj4iq', 'jma:131e5y5']]]) {
  const sel = items.filter(i => ids.includes(i.id)), now = Math.max(...sel.map(i => i.time)) + 4 * 60000;
  const d = decide(sel, emptyState(now - 3600000), { now });
  for (const post of plan(d.cands, d.state, { now }).posts) { const c = compose(post); jobs.push({ id: 'real-' + name, card: c.card }); caps.push('===== ' + name + ' =====\n' + c.caption + '\n\n--- 代替テキスト ---\n' + c.alt); }
}
await mkdir(out, { recursive: true });
for (const r of await renderCards(jobs, out)) console.log(r.id.padEnd(14), (r.bytes / 1024).toFixed(0) + ' KB', JSON.stringify(r.check));
await writeFile(path.join(out, 'captions.txt'), caps.join('\n\n\n') + '\n');
