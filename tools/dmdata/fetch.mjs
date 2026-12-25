// 検証用：DMDATA.JP の Archive API から、気象警報、地震・津波などの電文（気象庁の XML そのまま）を1日1ファイルで控える。
// ・自動投稿とは別の処理。GitHub の Actions で手動で動かす（.github/workflows/dmdata.yml）。
// ・鍵は環境変数 DMDATA_API_KEY から読み、api.dmdata.jp と data.api.dmdata.jp にだけ送る。画面にもファイルにも出さない。
// ・DMDATA.JP が独自に作った JSON は残さない。残すのは、気象庁が配信した XML のうち、検証に使う種類だけ。
// ・本体の取得は「5分に50件まで」の決まりがあるので、1件ごとに間隔をあける。
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const run = promisify(execFile);
const API = 'https://api.dmdata.jp', DATA = 'https://data.api.dmdata.jp', WEATHER = 'telegram.weather', QUAKE = 'telegram.earthquake';
export const KEEP = /^(VPWW54|VPWW5[5-9]|VPWW6[01]|VPNO50|VXWW\d\d|VXKO\d\d)_[A-Z]{4}_\d+_[0-9a-f]+\.xml$/;
/** 控える電文の組。cls は DMDATA.JP の契約の区分。outlook は、市町村ごとに3時間刻みで危険度を予想した「気象警報・注意報時系列情報」（VPWP50、2026-05-28 から）。別のフォルダに分ける。 */
export const SETS = {
  telegrams: { dir: 'telegrams', cls: WEATHER, keep: KEEP, xz: '-6e' },
  outlook: { dir: 'outlook', cls: WEATHER, keep: /^VPWP50_[A-Z]{4}_\d+_[0-9a-f]+\.xml$/, xz: '-6 -T0' },   // 1通が大きいので、圧縮は並列にして早く終わらせる
  // 地震・津波：震度速報・震源・震度・活動状況・回数・震源要素更新・長周期（VXSE）、津波警報など（VTSE）、南海トラフ・後発地震（VYSE）。緊急地震速報（VXSE4x）は再配布の制限があるので控えない
  quakes: { dir: 'quakes', cls: QUAKE, keep: /^(VXSE5[1236]|VXSE6[012]|VTSE4[12]|VTSE5[123]|VYSE5[012]|VYSE60)_[A-Z]{4}_\d+_[0-9a-f]+\.xml$/, xz: '-6e' }
};
export const TRIAL = ['2026-06-15', '2026-08-13', '2026-12-18'];   // 試し：欠けていた6月、千葉の特別警報、手元の記録と比べられる日
export const TRIAL_QUAKE = ['2020-11-22', '2022-03-16', '2024-01-01'];   // 試し：いちばん古いころ、福島県沖（震度6強）、能登半島地震（震度7・大津波警報）
const DAY = /^\d{4}-\d\d-\d\d$/;
const shift = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
const wait = ms => new Promise(r => setTimeout(r, ms));

export function daysBetween(from, to) {
  if (![from, to].every(d => DAY.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d))) throw new Error('日付は 2026-08-13 の形で指定してください');
  const out = []; for (let t = Date.parse(from); t <= Date.parse(to); t += 864e5) out.push(new Date(t).toISOString().slice(0, 10));
  if (!out.length) throw new Error('開始日が終了日より後です');
  if (out.length > 3000) throw new Error('一度に指定できるのは3000日までです');
  return out;
}

/** 鍵は2つの送り先にだけ付ける。転送先（別のサーバー）には付けない。混み合い・一時的な失敗は、間隔をのばしてやり直す。 */
async function request(url, key, { fetchFn, sleep }) {
  const u = new URL(url);
  if (![API, DATA].includes(u.origin)) throw new Error('想定していない送り先です');
  for (let i = 0; ; i++) {
    let res;
    try {
      res = await fetchFn(u.href, { headers: { Authorization: 'Basic ' + Buffer.from(key + ':').toString('base64') }, redirect: 'manual', signal: AbortSignal.timeout(180000) });
      const to = res.status >= 300 && res.status < 400 && res.headers.get('location');
      if (to) { const v = new URL(to, u); if (v.protocol !== 'https:') throw new Error('転送先が https ではありません'); res = await fetchFn(v.href, { redirect: 'error', signal: AbortSignal.timeout(180000) }); }
    } catch (e) { if (i >= 5) throw new Error('通信できませんでした（' + (e.name || 'エラー') + '）'); await sleep(5000 * 2 ** i); continue; }
    if (res.ok) return res;
    if ((res.status === 429 || res.status >= 500) && i < 5) { await sleep(20000 * 2 ** i); continue; }
    const hint = { 401: '鍵が正しくないか、登録されていません', 403: '鍵の権限（archive.list と archive.data）か、契約（気象警報・注意報関連、地震・津波関連）を確かめてください', 429: '取得の上限に達しました' }[res.status] || '';
    let why = ''; try { why = String(JSON.parse(await res.text()).error.message).split(key).join('***').replace(/[^\x20-\x7e]/g, ' ').slice(0, 200); } catch { /* 説明がなければ番号だけ */ }
    const err = new Error('DMDATA.JP の返事：' + res.status + (why ? ' ' + why : '') + (hint ? '（' + hint + '）' : '')); err.status = res.status; throw err;
  }
}

export async function listArchives(from, to, key, io, cls = WEATHER) {
  const found = new Map(); let cursor = '';
  for (let page = 0; page < 50; page++) {
    const q = new URLSearchParams({ classification: cls, datetime: from + '~' + to, limit: '100' }); if (cursor) q.set('cursorToken', cursor);
    const j = await (await request(API + '/v2/archive?' + q, key, io)).json();
    if (j.status !== 'ok' || !Array.isArray(j.items)) throw new Error('一覧の形式が違います');
    for (const it of j.items) if (it.classification === cls && DAY.test(it.date) && /^[\w-]+$/.test(String(it.id))) found.set(it.date, { id: String(it.id), count: Number(it.dataCount), size: Number(it.fileSize) });
    if (!j.nextToken) return found;
    cursor = j.nextToken; await io.sleep(1000);
  }
  throw new Error('一覧が長すぎます');
}

/** 1日分の tar.gz を開き、要る電文だけを tar.xz に詰め直す（似た電文が多いので、まとめて圧縮すると小さくなる）。 */
export async function repack(buf, day, outDir, set = SETS.telegrams) {
  const tmp = await mkdtemp(path.join(tmpdir(), 'dm-'));
  try {
    const src = path.join(tmp, 'in.tar.gz'), x = path.join(tmp, 'x'); await mkdir(x); await writeFile(src, buf);
    await run('tar', ['-xzf', src, '-C', x, '--no-same-owner', '--no-same-permissions'], { maxBuffer: 1 << 26 });
    const names = [], dirs = new Map(); let total = 0;
    for (const e of await readdir(x, { withFileTypes: true, recursive: true })) {
      if (!e.isFile()) continue; total++;
      if (set.keep.test(e.name) && !dirs.has(e.name)) { dirs.set(e.name, e.parentPath ?? e.path); names.push(e.name); }
    }
    names.sort((a, b) => a < b ? -1 : 1);
    const y = path.join(tmp, 'y'); await mkdir(y); const types = {}; let raw = 0;
    for (const n of names) { const b = await readFile(path.join(dirs.get(n), n)); raw += b.length; await writeFile(path.join(y, n), b); const t = n.slice(0, 6); types[t] = (types[t] || 0) + 1; }
    const dir = path.join(outDir, set.dir, day.slice(0, 7)), out = path.join(dir, day + '.tar.xz'), list = path.join(tmp, 'list');
    await mkdir(dir, { recursive: true }); await writeFile(list, names.map(n => n + '\n').join(''));
    await run('tar', ['--sort=name', '--mtime=@0', '--owner=0', '--group=0', '--numeric-owner', '-cJf', out, '-C', y, '-T', list], { env: { ...process.env, XZ_OPT: set.xz }, maxBuffer: 1 << 26 });
    const packed = (await readFile(out)).length;
    const info = { day, files: total, kept: names.length, types, rawBytes: raw, packedBytes: packed };
    await writeFile(path.join(dir, day + '.json'), JSON.stringify(info) + '\n');
    return info;
  } finally { await rm(tmp, { recursive: true, force: true }); }
}

/** まだ控えていない日を、新しい日から順に、最大 max 日ぶん取る（途中で止まっても、新しい分から使える）。残りの日数を返す。 */
export async function fetchDays({ days, have, key, outDir, max = 60, gapMs = 6500, set = SETS.telegrams, io = { fetchFn: fetch, sleep: wait }, log = console.log }) {
  if (!key) throw new Error('鍵 DMDATA_API_KEY が登録されていません');
  const todo = days.filter(d => !have.has(d)); if (!todo.length) return { got: 0, left: 0, missing: [] };
  const map = await listArchives(shift(todo[0], -1), shift(todo.at(-1), 1), key, io, set.cls)   /* 端の日が含まれない場合に備えて、前後1日ずつ広く聞く */, missing = todo.filter(d => !map.has(d)), ready = todo.filter(d => map.has(d)).reverse();
  let got = 0;
  for (const d of ready.slice(0, max)) {
    const t0 = Date.now();
    const res = await request(DATA + '/v1/archive/' + map.get(d).id, key, io);
    const r = await repack(Buffer.from(await res.arrayBuffer()), d, outDir, set); got++;
    log(`${d}：全${r.files}件のうち${r.kept}件を控えた（${(r.packedBytes / 1e6).toFixed(2)} MB） ${Object.entries(r.types).map(([k, v]) => k + '=' + v).join(' ')}`);
    await io.sleep(Math.max(0, gapMs - (Date.now() - t0)));   // 取り始めから取り始めまでを6.5秒以上あける（5分に50件より少ない）
  }
  return { got, left: ready.length - got, missing };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const e = process.env, set = SETS[e.DM_SET || 'telegrams'], days = e.DM_MODE === 'trial' ? TRIAL : e.DM_MODE === 'quake-trial' ? TRIAL_QUAKE : daysBetween(e.DM_FROM, e.DM_TO);
    const have = new Set((await readFile(e.DM_HAVE, 'utf8').catch(() => '')).split('\n').filter(Boolean));
    const r = await fetchDays({ days, have, key: (e.DMDATA_API_KEY || '').trim(), outDir: 'dmdata-new', set });
    if (r.missing.length) console.log('::notice::DMDATA.JP の一覧にない日：' + r.missing.join(' '));
    console.log(`今回 ${r.got} 日、残り ${r.left} 日`); await writeFile(e.DM_LEFT, String(r.left));
  } catch (err) { console.log('::error::' + err.message); process.exit(1); }
}
