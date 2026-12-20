// 状態（どこまで判断したか）と記録（何を投稿し、何を見送ったか）の読み書き。
// GitHub では data ブランチに置く。鍵などの秘密はここには書かない。
import { readFile, writeFile, appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { emptyState } from './decide.mjs';

const fileOf = (dir, mode) => path.join(dir, mode === 'live' ? 'state.json' : 'state.dry.json');

export async function loadState(dir, mode, now) {
  try {
    const st = JSON.parse(await readFile(fileOf(dir, mode), 'utf8'));
    if (st && st.version === 1 && st.seen && st.ep) return { state: st, first: false };
  } catch (e) { if (e.code !== 'ENOENT') throw new Error('状態のファイルが読めません（' + fileOf(dir, mode) + '）: ' + e.message); }
  return { state: emptyState(now), first: true };
}

export async function saveState(dir, mode, state) {
  await mkdir(dir, { recursive: true });
  const sorted = { ...state, seen: Object.fromEntries(Object.entries(state.seen).sort()), ep: Object.fromEntries(Object.entries(state.ep).sort()) };
  await writeFile(fileOf(dir, mode), JSON.stringify(sorted, null, 1) + '\n');
}

const iso = ms => new Date(ms + 9 * 3600000).toISOString().replace('Z', '+09:00');   // 日本時間で書く

/** 記録を1行足す（月ごとのファイル）。時刻は日本時間 */
export async function appendLog(dir, now, entry) {
  const d = path.join(dir, 'log'); await mkdir(d, { recursive: true });
  const row = { at: iso(now), ...entry }; if (row.issued != null) row.issued = iso(row.issued);
  await appendFile(path.join(d, iso(now).slice(0, 7) + '.jsonl'), JSON.stringify(row) + '\n');
}

export async function readJson(file) { try { return JSON.parse(await readFile(file, 'utf8')); } catch (e) { return null; } }
export async function writeJson(file, obj) { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, JSON.stringify(obj, null, 1) + '\n'); }
