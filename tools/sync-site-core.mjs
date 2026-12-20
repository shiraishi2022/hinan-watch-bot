// サイト本体（ひなんウォッチの index.html）から、災害情報の読み取りと危険度の判定をしている部分を
// そのまま取り出して src/site-core.mjs を作り直す。
//
// 使い方:  node tools/sync-site-core.mjs <index.html のパス または URL>
//          node tools/sync-site-core.mjs --check <パス または URL>   （書き換えずに、ずれがないかだけ調べる）
//
// 判定の中身をここで書き直さず、サイトと同じ文面のまま使うことで、
// 「サイトに出るレベル」と「投稿されるレベル」が食い違わないようにしている。
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'site-core.mjs');
const KEYS = ['appName', 'sev1', 'sev2', 'sev3', 'sev4', 'sev5', 'lv', 'srcJma', 'depth', 'shallow', 'maxInt', 'lower', 'upper', 'epiUnknown',
  'c_eq', 'c_tsunami', 'c_volcano', 'c_ash', 'c_warn', 'c_rain', 'c_typhoon', 'c_tornado', 'c_wxinfo', 'c_marine', 'c_heat'];

// 「start で始まる行」から「end だけの行」までを取り出す
function block(src, start, end) {
  const a = src.indexOf('\n' + start);
  if (a < 0) throw new Error('見つかりません: ' + start);
  const b = src.indexOf('\n' + end + '\n', a);
  if (b < 0) throw new Error('終わりが見つかりません: ' + start);
  return src.slice(a + 1, b + 1 + end.length);
}

export function build(html) {
  const src = html.replace(/\r\n/g, '\n');
  const core = block(src, 'const Core = (() => {', '})();');
  const kind = block(src, 'const KIND = {', '};');
  const prefn = block(src, 'const PREFN = [', '];');
  const i18n = block(src, 'const I18N = {', '};');
  const sevcol = (src.match(/\nconst SEVCOL = (\[[^\n]*\]);/) || [])[1];
  if (!sevcol) throw new Error('見つかりません: SEVCOL');
  // 文言の表は大きいので、使う行だけを値として取り出す（サイト本体の文面を評価するだけで、外部の入力は入らない）
  const all = new Function(i18n + '\nreturn I18N;')();
  const txt = {};
  for (const k of KEYS) { if (!all[k]) throw new Error('文言がありません: ' + k); txt[k] = all[k]; }
  const sprite = [...src.matchAll(/<symbol id="(k-[a-z]+|m-bell)" viewBox="([^"]+)">([\s\S]*?)<\/symbol>/g)].map(m => [m[1], m[2], m[3]]);
  if (sprite.length < 10) throw new Error('紋の図形が見つかりません');
  const digest = createHash('sha256').update([core, kind, prefn, sevcol, JSON.stringify(txt), JSON.stringify(sprite)].join('\n')).digest('hex').slice(0, 16);
  const out = `// このファイルは tools/sync-site-core.mjs が、サイト本体（ひなんウォッチ）から取り出して作ったものです。
// 手で書き換えないでください。サイトの判定を変えたときは、もう一度 sync-site-core.mjs を実行します。
// 取り出した内容の指紋: ${digest}
import { DOMParser } from '@xmldom/xmldom';

${core}

${kind}

${prefn}

const SEVCOL = ${sevcol};
const TXT = ${JSON.stringify(txt)};
const SPRITE = ${JSON.stringify(Object.fromEntries(sprite.map(s => [s[0], { viewBox: s[1], body: s[2] }])))};
const SITE_CORE_DIGEST = '${digest}';

export { Core, KIND, PREFN, SEVCOL, TXT, SPRITE, SITE_CORE_DIGEST };
`;
  return { out, digest };
}

async function load(where) {
  if (/^https?:\/\//.test(where)) {
    const r = await fetch(where, { headers: { 'user-agent': 'hinan-watch-bot sync-check' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  }
  return await readFile(where, 'utf8');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), check = args[0] === '--check', where = args[check ? 1 : 0];
  if (!where) { console.error('使い方: node tools/sync-site-core.mjs [--check] <index.html のパス または URL>'); process.exit(2); }
  const { out, digest } = build(await load(where));
  if (check) {
    const cur = await readFile(OUT, 'utf8').catch(() => '');
    const have = (cur.match(/SITE_CORE_DIGEST = '([0-9a-f]+)'/) || [])[1] || '(なし)';
    if (have === digest) { console.log('サイト本体と同じ判定です（指紋 ' + digest + '）'); }
    else {
      console.log('サイト本体（' + where + '）と、このプログラムの危険度の判定が違います。サイト: ' + digest + ' ／ このプログラム: ' + have);
      console.log('・このプログラムの方を先に直した場合（サイトのアップロード待ち）：直したサイトをアップロードすれば、この表示は消えます。取り込み直すと古い判定に戻るので、取り込み直さないでください。');
      console.log('・サイトの判定を変えてアップロードした場合：node tools/sync-site-core.mjs で取り込み直してください。');
      process.exit(1);
    }
  } else {
    await writeFile(OUT, out);
    console.log('src/site-core.mjs を作りました（指紋 ' + digest + '）');
  }
}
