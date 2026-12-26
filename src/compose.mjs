// 投稿の中身（画像に入れる文字、説明文、画像の代替テキスト）を組み立てる。通信はしない。
import { createHash } from 'node:crypto';
import { Core, KIND, PREFN, TXT, SPRITE, SEVCOL } from './site-core.mjs';
import { areaOf, phenomena } from './decide.mjs';

export const SITE_NAME = TXT.appName[0], SITE_URL = 'saigai.hinan.org';
const Z = n => String(n).replace(/[0-9]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xFEE0));   // 半角数字 → 全角数字
const clean = s => String(s || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/[ \u3000]+/g, ' ').replace(/ ?([。、）】]) ?/g, '$1').trim();
const SHORT = 300, SEG = new Intl.Segmenter('ja', { granularity: 'grapheme' }), graphemes = s => [...SEG.segment(s)].length;
const cut = (s, n) => { const a = [...s]; return a.length <= n ? s : a.slice(0, n - 1).join('') + '…'; };

// 日本時間での日時（動かす場所の時計が UTC でも、必ず日本時間で書く）
const DTF = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' });
export function jst(ms) {
  const p = Object.fromEntries(DTF.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, w: p.weekday, h: +p.hour, mi: p.minute, date: p.month + '月' + p.day + '日（' + p.weekday + '）', time: (+p.hour) + '時' + p.minute + '分' };
}
export const when = ms => { const t = jst(ms); return t.date + t.time; };

const SHINDO = { '7': '７', '6+': '６強', '6-': '６弱', '5+': '５強', '5-': '５弱', '4': '４', '3': '３' };
const SHINDO_EN = { '7': '7', '6+': '6 Upper', '6-': '6 Lower', '5+': '5 Upper', '5-': '5 Lower', '4': '4', '3': '3' };
const prefJa = i => Core.PREFS[i] ? Core.PREFS[i][0] : '', prefEn = i => PREFN[0][i] || '';
const kindEn = k => (KIND[k] || KIND[String(k).replace(/（[^）]*）$/, '')] || [''])[0];
const levelName = n => TXT['sev' + n][0], levelNameEn = n => TXT['sev' + n][1];

// 1件の情報から、見出しに使う言葉を決める
export function describe(it, level) {
  const area = it.type === 'atom' ? areaOf(it) : '';
  const base = { cat: it.cat, level, area, areaEn: it.pref != null ? prefEn(it.pref) : '', text: clean(it.text), issuer: it.place || '', time: it.time, timeWord: '発表', source: TXT.srcJma[0] };
  if (it.type === 'quake') {
    const prefs = Object.entries(it.prefSev || {}).filter(e => e[1] >= 3).map(e => +e[0]).sort((a, b) => a - b);
    return { ...base, kind: '地震情報', kindEn: 'Earthquake', hero: it.maxi ? '最大震度' + (SHINDO[it.maxi] || it.maxi) : (it.mag ? 'マグニチュード' + it.mag : '地震'), heroEn: it.maxi ? 'Max. intensity ' + (SHINDO_EN[it.maxi] || it.maxi) + ' (JMA scale)' : '',
      area: it.anm || '', areaEn: it.en_anm || '', timeWord: 'ごろ発生', issuer: '',
      facts: [['震源', it.anm || '調査中'], it.mag ? ['規模', 'マグニチュード ' + it.mag] : null, it.depth == null ? null : ['深さ', it.depth === 0 ? 'ごく浅い' : '約' + it.depth + 'km'], prefs.length ? ['震度５弱以上', prefs.map(prefJa).join('・')] : null].filter(Boolean),
      text: '', tags: ['地震', ...prefs.slice(0, 3).map(prefJa)] };
  }
  if (it.type === 'kind') return { ...base, kind: '地震に関する情報', kindEn: 'Earthquake information', hero: it.kind, heroEn: kindEn(it.kind), area: '', issuer: '', text: '気象庁が「' + it.kind + '」を発表しました。くわしい内容は、気象庁のページで確かめてください。', tags: [it.kind] };
  const tagArea = it.pref != null ? [prefJa(it.pref)] : [];
  if (it.cat === 'warn') {
    const kind = level >= 5 ? '特別警報' : level === 4 ? '危険警報' : '気象警報', ph = phenomena(it);
    return { ...base, kind, kindEn: level >= 5 ? 'Emergency warning' : level === 4 ? 'Danger-level warning' : 'Weather warning', hero: area, heroEn: base.areaEn, chips: ph.join('・'), tags: [kind, ...tagArea] };
  }
  if (it.cat === 'tsunami') {
    const kind = level >= 5 ? '大津波警報' : level === 4 ? '津波警報' : '津波注意報';
    return { ...base, kind: '津波', kindEn: level >= 5 ? 'Major tsunami warning' : level === 4 ? 'Tsunami warning' : 'Tsunami advisory', hero: kind, heroEn: '', area: '', tags: [kind, '津波'] };
  }
  if (it.cat === 'volcano') {
    const lv = (clean(it.head + it.text).match(/レベル([１-５1-5])/) || [])[1];
    const kind = /噴火速報/.test(it.kind) ? '噴火速報' : '噴火警報';
    return { ...base, kind, kindEn: kind === '噴火速報' ? 'Eruption notice' : 'Volcanic warning', hero: area, heroEn: '', chips: lv && kind === '噴火警報' ? '噴火警戒レベル' + Z(lv.replace(/[１-５]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))) : '', tags: [kind, area] };
  }
  if (it.kind === '指定河川洪水予報') {
    const k = (String(it.head).match(/氾濫(?:注意|警戒|危険|発生)情報/) || [])[0] || '指定河川洪水予報';
    return { ...base, kind: k, kindEn: kindEn('指定河川洪水予報'), hero: area, heroEn: '', tags: [k, area, ...tagArea] };
  }
  const kind = it.kind || TXT['c_' + it.cat][0];
  return { ...base, kind, kindEn: kindEn(kind), hero: area || kind, heroEn: base.areaEn, tags: [kind, ...tagArea] };
}

const GROUP_LABEL = { warn: lv => lv >= 5 ? '特別警報' : lv === 4 ? '危険警報' : '気象警報', dosha: () => '土砂災害警戒情報', river: () => '指定河川洪水予報' };
const GROUP_EN = { warn: lv => lv >= 5 ? 'Emergency warnings' : lv === 4 ? 'Danger-level warnings' : 'Weather warnings', dosha: () => 'Landslide alert information', river: () => 'River flood forecasts' };
const GROUP_UNIT = { warn: '地域', dosha: '府県', river: '河川' };

const tag = s => '#' + String(s).replace(/[^\p{L}\p{N}_]/gu, '');
const NOTE = '危険度は ' + SITE_NAME + ' 独自の5段階の目安で、公式の「警戒レベル」そのものではありません。';

/**
 * @param post  plan() が返した投稿の単位（single / digest）
 * @param extra { tsunami: { prefSev } }  津波の電文本体から読んだ、県ごとの発表
 * @returns {{ id, card, caption, alt }}
 */
export function compose(post, extra) {
  const level = post.level, ids = post.cands.flatMap(c => c.ids).sort();
  const id = 'hw-' + createHash('sha256').update(ids.join('|')).digest('hex').slice(0, 10);
  const glyph = cat => SPRITE['k-' + cat] || SPRITE['k-sai'];
  const common = { id, level, levelName: levelName(level), levelNameEn: levelNameEn(level), color: SEVCOL[level], site: SITE_NAME, url: SITE_URL, bell: SPRITE['m-bell'], note: NOTE };
  let card, lines, tags, title, alt, en = '', brief;

  if (post.type === 'digest') {
    const ds = post.cands.map(c => describe(c.item, c.level)), first = ds[0];
    const kind = GROUP_LABEL[post.group](level), unit = GROUP_UNIT[post.group];
    const t0 = Math.min(...ds.map(d => d.time)), t1 = Math.max(...ds.map(d => d.time));
    const span = jst(t0).date + (t0 === t1 ? jst(t0).time : jst(t0).time + '〜' + (jst(t0).date === jst(t1).date ? '' : jst(t1).date) + jst(t1).time);
    const rows = ds.map((d, i) => ({ k: d.area, v: d.chips || (post.group === 'river' ? d.kind : ''), why: post.cands[i].why }));
    const inEffect = post.cands.some(c => c.why === 'current');   // 頼まれて「いま出ているもの」を出すときは「発表中」と書く（新しく出たわけではないため）
    card = { ...common, layout: 'digest', glyph: glyph(first.cat), kind, kindEn: GROUP_EN[post.group](level), hero: ds.length + unit, heroSub: inEffect ? 'に発表中' : 'に新しく発表', rows, when: span + ' 発表', issuer: first.source };
    title = '【' + kind + '】' + ds.length + unit + (inEffect ? 'に発表中' : 'に新しく発表');
    lines = ds.map(d => '・' + d.area + (d.chips ? '（' + d.chips + '）' : post.group === 'river' ? '（' + d.kind + '）' : '') + ' ' + jst(d.time).time + '\n　' + cut(d.text, 90));
    brief = ds.map(d => d.area + (d.chips ? '（' + d.chips + '）' : post.group === 'river' ? '（' + d.kind + '）' : ''));
    tags = [kind, ...ds.slice(0, 4).map(d => d.tags[1]).filter(Boolean)];
    en = GROUP_EN[post.group](level) + (inEffect ? ' in effect for ' : ' newly issued for ') + ds.length + (ds.length === 1 ? ' area' : ' areas');
    alt = kind + '。' + ds.map(d => d.area + (d.chips ? '（' + d.chips + '）' : '')).join('、') + (inEffect ? 'に発表中' : 'に新しく発表') + '。危険度' + level + '（' + levelName(level) + '）。' + span + ' 発表、' + first.source + '。';
  } else {
    const c = post.cands[0], d = describe(c.item, c.level);
    card = { ...common, layout: 'single', glyph: glyph(d.cat), kind: d.kind, kindEn: d.kindEn, hero: d.hero, heroEn: d.heroEn, chips: d.chips || '', text: d.text, facts: d.facts || null, when: when(d.time) + ' ' + d.timeWord, issuer: [d.source, d.issuer].filter((v, i, a) => v && a.indexOf(v) === i).join('　'), update: c.why === 'update' || c.why === 'raised' };
    if (d.cat === 'tsunami') {
      const ps = (extra && extra.tsunami && extra.tsunami.prefSev) || {}, by = lv => Object.keys(ps).filter(q => ps[q] === lv).map(q => prefJa(+q));
      card.facts = [['大津波警報', by(5)], ['津波警報', by(4)], ['津波注意報', by(3)]].filter(f => f[1].length).map(f => [f[0], f[1].join('・')]);
      if (!card.facts.length) card.facts = null;
    }
    title = '【' + d.kind + '】' + (d.kind === d.hero ? '' : d.hero) + (d.chips ? '　' + d.chips : '');
    lines = [];
    if (card.facts) lines.push(card.facts.map(f => f[0] + '：' + f[1]).join('\n'));
    if (d.text) lines.push(cut(d.text, 900));
    tags = d.tags;
    alt = [d.kind, d.kind === d.hero ? '' : d.hero, d.chips, '危険度' + level + '（' + levelName(level) + '）', card.when, card.issuer, card.facts ? card.facts.map(f => f[0] + ' ' + f[1]).join('、') : '', cut(d.text, 500)].filter(Boolean).map(v => v.replace(/。+$/, '')).join('。') + '。';
    en = [d.kindEn, d.heroEn || d.areaEn].filter(Boolean).join(': ');
  }

  const hash = [...new Set([...tags.filter(Boolean).map(tag).filter(t => t.length > 1), '#防災', '#災害情報', '#' + SITE_NAME])].slice(0, 8).join(' ');
  let body = lines.join('\n\n');
  const head = title.trim() + '\n危険度 ' + level + '／5（' + levelName(level) + '）\n' + card.when + (card.issuer ? '　' + card.issuer : '');
  const foot = '最新の情報は、気象庁やお住まいの自治体の発表で確かめてください。この投稿のあとに、内容が変わったり解除されたりすることがあります。\n\n'
    + '地図と一覧は「' + SITE_NAME + '」https://' + SITE_URL + '（プロフィールのリンクから開けます）\n'
    + '出典：気象庁の発表をもとに ' + SITE_NAME + ' が作成。自動で投稿しています。\n' + NOTE + '\n'
    + '投稿番号：' + id + '\n\n'   // 二重投稿を防ぐための目印（最近の投稿にこの番号があれば、もう投稿しない）。注意書きの最後に小さく置く
    + (en ? 'EN: ' + en + ' — level ' + level + ' of 5 (' + levelNameEn(level) + ') on Hinan Watch\'s own scale. Automated post based on Japan Meteorological Agency information.\n\n' : '') + hash;
  const room = 2150 - [...head].length - [...foot].length - 4;
  if ([...body].length > room) body = cut(body, Math.max(0, room));
  const caption = [head, body, foot].filter(Boolean).join('\n\n');
  // Bluesky 用の短い文（300文字まで）。くわしい内容は画像と代替テキストに入れる
  const sHead = title.trim() + '\n危険度' + level + '／5（' + levelName(level) + '・独自の目安）\n' + card.when + (card.issuer ? '　' + card.issuer : '');
  const sFoot = '最新の情報は気象庁や自治体の発表で確かめてください（自動投稿）\nhttps://' + SITE_URL + '\n' + [...new Set([tag(tags[0]), '#防災'])].filter(t => t.length > 1).join(' ');
  const sRoom = SHORT - graphemes(sHead) - graphemes(sFoot) - 4;
  let sBody = '';
  if (brief) {   // 地域は途中で切らず、入りきらない分は数で示す
    for (let n = brief.length; n > 0; n--) { sBody = brief.slice(0, n).join('、') + (n < brief.length ? '、ほか' + (brief.length - n) : ''); if (graphemes(sBody) <= sRoom) break; sBody = ''; }
  } else {
    const facts = card.facts ? card.facts.map(f => f[0] + '：' + f[1]).join('\n') : '', text = lines.length > (card.facts ? 1 : 0) ? lines.at(-1).replace(/\n/g, ' ') : '';
    sBody = cut([facts, text].filter(Boolean).join('\n'), Math.max(1, sRoom));
  }
  const short = [sHead, sBody, sFoot].filter(Boolean).join('\n\n');
  return { id, card, caption, alt: cut(alt, 990), short, shortAlt: cut(alt, 960) + ' 投稿番号：' + id };
}
