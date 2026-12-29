// Bluesky 用の英語の投稿（本文300文字まで・画像に入れる文字・代替テキスト）を組み立てる。通信はしない。
import { createHash } from 'node:crypto';
import { KIND, PREFN, SPRITE, SEVCOL } from './site-core.mjs';
import { areaOf, phenomena } from './decide.mjs';
import { country, flag, placeCountry } from './overseas.mjs';
import { HAZARD } from './overseas-names.mjs';

const SITE = 'Hinan Watch', URL_ = 'saigai.hinan.org', LEVEL = ['', 'Info', 'Advisory', 'Warning', 'Danger', 'Extreme'], SHORT = 298;   // 先頭の国旗と空白の2文字ぶんを空けておく
/** 投稿のリンクの行き先。見た目は https://saigai.hinan.org のまま、押すと世界（地球儀）の表示で開く。場所が分かるときは、そこが正面に来るようにする（サイトの ?view=world&at=緯度,経度） */
export function siteLink(pts) {
  const ps = (pts || []).filter(p => p && Number.isFinite(p[0]) && Number.isFinite(p[1])); if (!ps.length) return 'https://' + URL_ + '/?view=world';
  const lon0 = ps[0][1], mid = ps.reduce((a, p) => [a[0] + p[0] / ps.length, a[1] + (((p[1] - lon0 + 540) % 360) - 180) / ps.length], [0, 0]), r = v => String(Math.round(v * 10) / 10 + 0);   // 経度は、日付変更線をまたいでも近い側で平均する
  return 'https://' + URL_ + '/?view=world&at=' + r(mid[0]) + ',' + r((((lon0 + mid[1]) + 540) % 360) - 180);
}
const HOME_LL = { US: [39, -98], KR: [36.3, 127.9], TW: [23.7, 121] }, STATE_LL = { Alaska: [64, -152], Hawaii: [20.5, -157], Guam: [13.4, 144.8], 'Puerto Rico': [18.2, -66.4], 'American Samoa': [-14.3, -170.7] };
const placeOf = i => i.ll || (i.c === 'US' && i.areas.length === 1 && STATE_LL[i.areas[0]]) || HOME_LL[i.c] || null;
const SEG = new Intl.Segmenter('en', { granularity: 'grapheme' }), glen = s => [...SEG.segment(s)].length;
const cut = (s, n) => { const a = [...s]; return a.length <= n ? s : a.slice(0, n - 1).join('') + '…'; };
const fmt = (ms, tz) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map(x => [x.type, x.value])); return p.day + ' ' + p.month + ' ' + p.year + ', ' + p.hour + ':' + p.minute; };
export const whenJst = ms => fmt(ms, 'Asia/Tokyo') + ' JST', whenUtc = ms => fmt(ms, 'UTC') + ' UTC';
const uniq = a => [...new Set(a.filter(Boolean))], cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const and = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1), tag = s => '#' + s.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');
/** 途中で切らず、入りきらない分は数で示す */
export function listFit(a, room, unit = 'more', sep = ', ') { for (let n = a.length; n > 0; n--) { const s = a.slice(0, n).join(sep) + (n < a.length ? sep + '+' + (a.length - n) + ' ' + unit : ''); if (glen(s) <= room) return s; } return ''; }

const PH = { 土砂災害: 'landslides', 低い土地の浸水: 'flooding in low-lying areas', 河川の増水: 'swollen rivers', 河川の氾濫: 'river flooding', 氾濫: 'river flooding', 大雨: 'heavy rain', 洪水: 'flooding', 暴風雪: 'blizzards', 暴風: 'violent winds', 大雪: 'heavy snow', 高波: 'high waves', 高潮: 'storm surge', 波浪: 'high waves', なだれ: 'avalanches', 着雪: 'snow accretion', 落雷: 'lightning', 竜巻: 'tornadoes' };
const AREA = { 宗谷地方: 'Soya, Hokkaido', '上川・留萌地方': 'Kamikawa and Rumoi, Hokkaido', '網走・北見・紋別地方': 'Abashiri, Kitami and Mombetsu, Hokkaido', '釧路・根室地方': 'Kushiro and Nemuro, Hokkaido', 十勝地方: 'Tokachi, Hokkaido', '胆振・日高地方': 'Iburi and Hidaka, Hokkaido', '石狩・空知・後志地方': 'Ishikari, Sorachi and Shiribeshi, Hokkaido', '渡島・檜山地方': 'Oshima and Hiyama, Hokkaido', 奄美地方: 'Amami, Kagoshima', 沖縄本島地方: 'Okinawa Main Island', 大東島地方: 'Daitojima, Okinawa', 宮古島地方: 'Miyakojima, Okinawa', 八重山地方: 'Yaeyama, Okinawa', 伊豆諸島: 'Izu Islands, Tokyo', 伊豆諸島北部: 'Northern Izu Islands, Tokyo', 伊豆諸島南部: 'Southern Izu Islands, Tokyo', 小笠原諸島: 'Ogasawara Islands, Tokyo' };
const VOLC = { 桜島: 'Sakurajima', 阿蘇山: 'Asosan', 浅間山: 'Asamayama', 口永良部島: 'Kuchinoerabujima', 諏訪之瀬島: 'Suwanosejima', 薩摩硫黄島: 'Satsuma-Iojima', 霧島山: 'Kirishimayama', 新燃岳: 'Shinmoedake', 草津白根山: 'Kusatsu-Shiranesan', 御嶽山: 'Ontakesan', 富士山: 'Fujisan (Mt. Fuji)', 箱根山: 'Hakoneyama', 伊豆大島: 'Izu-Oshima', 三宅島: 'Miyakejima', 西之島: 'Nishinoshima', 十勝岳: 'Tokachidake', 有珠山: 'Usuzan', 雌阿寒岳: 'Meakandake', 北海道駒ヶ岳: 'Hokkaido-Komagatake', 樽前山: 'Tarumaesan', 吾妻山: 'Azumayama', 安達太良山: 'Adatarayama', 磐梯山: 'Bandaisan', 蔵王山: 'Zaozan', 岩手山: 'Iwatesan', 秋田焼山: 'Akita-Yakeyama', 秋田駒ヶ岳: 'Akita-Komagatake', 鳥海山: 'Chokaisan', 那須岳: 'Nasudake', 新潟焼山: 'Niigata-Yakeyama', 焼岳: 'Yakedake', 雲仙岳: 'Unzendake', 九重山: 'Kujusan' };
const SHINDO = { '7': '7', '6+': '6 Upper', '6-': '6 Lower', '5+': '5 Upper', '5-': '5 Lower', '4': '4', '3': '3' };
const pref = i => (i == null ? '' : PREFN[0][i] || ''), kindEn = k => (KIND[k] || KIND[String(k).replace(/（[^）]*）$/, '')] || ['Disaster information'])[0];
/** 日本の地域名。決まった英語名がないもの（川の名前など）は、日本語の名前をそのまま残す */
export function areaEn(it) {
  const a = areaOf(it); if (AREA[a]) return AREA[a];
  if (it.cat === 'volcano') { const k = Object.keys(VOLC).filter(v => a.includes(v)).map(v => VOLC[v]); return k.length ? k.join(', ') : a; }
  if (it.kind === '指定河川洪水予報') return a + (pref(it.pref) ? ' (' + pref(it.pref) + ')' : '');
  if (/奄美地方.{0,2}除く/.test(a)) return 'Kagoshima (except Amami)';
  return pref(it.pref) || a;
}
export function describeEn(it, level) {
  const b = { cat: it.cat, area: it.type === 'atom' ? areaEn(it) : '', ph: [], facts: null, say: '', tag: 'Japan' };
  if (it.type === 'quake') { const ps = Object.entries(it.prefSev || {}).filter(e => e[1] >= 3).map(e => +e[0]).sort((x, y) => x - y).map(pref);
    return { ...b, kind: 'Earthquake', hero: it.maxi ? 'Max. intensity ' + (SHINDO[it.maxi] || it.maxi) : it.mag ? 'Magnitude ' + it.mag : 'Earthquake', sub: it.maxi ? 'on the JMA seismic scale (0–7)' : '', facts: [['Epicenter', it.en_anm || (it.anm ? it.anm : 'Under investigation')], it.mag && ['Magnitude', String(it.mag)], it.depth != null && ['Depth', it.depth === 0 ? 'Very shallow' : 'About ' + it.depth + ' km'], ps.length && ['5 Lower or more', ps.join(', ')]].filter(Boolean), tag: 'Earthquake' }; }
  if (it.type === 'kind') return { ...b, kind: 'Earthquake information', hero: kindEn(it.kind), say: 'The Japan Meteorological Agency has issued this information. See the JMA website for details.', tag: 'Earthquake' };
  if (it.cat === 'warn') { const ph = uniq(phenomena(it).map(p => PH[p])); return { ...b, kind: level >= 5 ? 'Emergency warning' : level === 4 ? 'Danger-level weather warning' : 'Weather warning', hero: b.area, ph, say: ph.length ? 'Be on alert for ' + and(ph) + '.' : '' }; }
  if (it.cat === 'tsunami') return { ...b, area: '', kind: 'Tsunami information', hero: level >= 5 ? 'Major tsunami warning' : level === 4 ? 'Tsunami warning' : 'Tsunami advisory', say: level >= 4 ? 'Leave the coast and rivers now and go to high ground.' : 'Get out of the water and stay away from the coast.', tag: 'Tsunami' };
  if (it.cat === 'volcano') { const lv = (String(it.head + it.text).normalize('NFKC').match(/レベル\s*([1-5])/) || [])[1], fast = /噴火速報/.test(it.kind); return { ...b, kind: fast ? 'Eruption notice' : 'Volcanic warning', hero: b.area, facts: lv && !fast ? [['Volcanic alert level', lv + ' of 5 (JMA)']] : null, say: fast ? 'An eruption has been reported. Move to safety if you are near the volcano.' : 'Stay out of the restricted area around the volcano.', tag: 'Volcano' }; }
  if (it.kind === '指定河川洪水予報') { const s = (String(it.head).match(/氾濫(警戒|危険|発生)情報/) || [])[1]; return { ...b, kind: s === '発生' ? 'River flooding is occurring' : s === '危険' ? 'River flood danger' : s === '警戒' ? 'River flood warning' : 'River flood forecast', hero: b.area, say: s === '発生' ? 'Flooding has occurred. If you are in danger, move to a safe place now.' : s === '危険' ? 'The river may overflow. Follow evacuation orders from your municipality.' : 'The water level is rising. Be ready to evacuate.', tag: 'Flood' }; }
  if (it.kind === '土砂災害警戒情報') return { ...b, kind: 'Landslide alert', hero: b.area, say: 'Very high risk of landslides. Follow evacuation orders from your municipality.', tag: 'Landslide' };
  const kind = it.cat === 'heat' ? 'Special heat stroke alert' : kindEn(it.kind); return { ...b, kind, hero: b.area || kind };
}

const NOTE = 'Levels are Hinan Watch\'s own 5-step guide, not an official scale. ';
const LABEL = { by: 'Automated posts from official alerts', scale: 'Level', update: 'Update', map: 'Map and list', more: n => '+ ' + n + ' more (see the image description)', tail: 'Always check your national weather service and local authorities.', sample: 'SAMPLE' };
const common = (id, level, cat) => ({ id, lang: 'en', label: { ...LABEL, more: LABEL.more('{n}') }, level, levelName: LEVEL[level], color: SEVCOL[level], site: SITE, url: URL_, bell: SPRITE['m-bell'], glyph: SPRITE['k-' + cat] || SPRITE['k-sai'], note: NOTE });
const hid = s => 'hw-' + createHash('sha256').update(s).digest('hex').slice(0, 10);
const scaleLine = l => 'Level ' + l + '/5 (' + LEVEL[l] + ', our own scale)';
/** 本文を300文字に収める。body(残りの文字数) が中身を返す */
function assemble(head, body, foot, tags) {
  const f = foot + '\nhttps://' + URL_ + '\n' + uniq(tags.map(tag)).filter(t => t.length > 1).slice(0, 2).join(' ');
  head = cut(head, SHORT - glen(f) - 2); const room = SHORT - glen(head) - glen(f) - 4;
  const b = room > 12 ? body(room) : ''; return [head, b, f].filter(Boolean).join('\n\n');
}

/** 国内（気象庁）の投稿。post は plan() が返したもの */
export function composeEn(post, extra) {
  const level = post.level, id = hid(post.cands.flatMap(c => c.ids).sort().join('|')), ds = post.cands.map(c => describeEn(c.item, c.level)), d = ds[0], src = 'Japan Meteorological Agency', foot = 'Source: JMA. Automated; check official updates.';
  let card, title, alt, short;
  if (post.type === 'digest') {
    const ts = post.cands.map(c => c.item.time), when = whenJst(Math.max(...ts)), cur = post.cands.some(c => c.why === 'current'), kinds = { warn: level >= 5 ? 'Emergency warnings' : level === 4 ? 'Danger-level weather warnings' : 'Weather warnings', dosha: 'Landslide alerts', river: level >= 5 ? 'River flooding is occurring' : level === 4 ? 'River flood danger' : 'River flood warnings' }[post.group], n = ds.length + (post.group === 'river' ? ' rivers' : ' areas');
    title = 'Japan: ' + kinds + (cur ? ' in effect' : '') + ' for ' + n; const rows = ds.map(x => ({ k: x.area.replace(/, Hokkaido$/, ''), v: cap(x.ph.join(', ')) })), names = ds.map(x => x.area.replace(/, (Hokkaido|Okinawa|Kagoshima|Tokyo)$/, ' ($1)') + (x.ph.length ? ': ' + x.ph.join(', ') : ''));
    card = { ...common(id, level, d.cat), kind: kinds, kindEn: '', hero: 'Japan', heroSub: n, rows, when: 'Latest: ' + when, issuer: src };
    short = assemble(title + '\n' + scaleLine(level) + '\nLatest issued ' + when, room => listFit(names, room, 'more', '; ') || listFit(ds.map(x => x.area.split(', ')[0]), room), foot, ['Japan', d.tag, 'DisasterAlert']);
    alt = title + '. ' + names.join('; ') + '. ' + scaleLine(level) + '. Latest issued ' + when + ' by ' + src + '.';
  } else {
    const c = post.cands[0], when = (c.item.type === 'quake' ? 'Occurred ' : 'Issued ') + whenJst(c.item.time), up = c.why === 'update' || c.why === 'raised';
    let facts = d.facts;
    if (d.cat === 'tsunami') { const ps = (extra && extra.tsunami && extra.tsunami.prefSev) || {}, by = l => Object.keys(ps).filter(q => ps[q] === l).map(q => pref(+q)); facts = [['Major warning', by(5)], ['Warning', by(4)], ['Advisory', by(3)]].filter(f => f[1].length).map(f => [f[0], f[1].join(', ')]); if (!facts.length) facts = null; }
    title = 'Japan: ' + (up ? 'Update – ' : '') + (d.cat === 'tsunami' ? d.hero : d.kind + (d.hero && d.hero !== d.kind ? ' – ' + d.hero : ''));
    card = { ...common(id, level, d.cat), kind: 'Japan: ' + d.kind, kindEn: '', hero: d.hero, heroEn: d.sub || '', chips: cap(d.ph.join(', ')), facts, text: d.say, when, issuer: src, update: up };
    const fx = (facts || []).map(f => f[0] + ': ' + f[1]);
    short = assemble(title + '\n' + scaleLine(level) + '\n' + when, room => { const s = [...fx, d.say].filter(Boolean).join('\n'); if (glen(s) <= room) return s; const g = fx.filter(x => !x.startsWith('Depth')).join('\n'); return cut(g || s, room); }, foot, ['Japan', d.tag, 'DisasterAlert']);
    alt = [title, ...fx, d.say.replace(/\.$/, ''), scaleLine(level), when + ', ' + src].filter(Boolean).join('. ') + '.';
  }
  return { id, link: siteLink(post.cands.map(c => c.item.lat != null ? [c.item.lat, c.item.lon] : [36.5, 138])), card: { ...card, nation: flag('JP') }, title, short: flag('JP') + ' ' + short, shortAlt: cut(alt, 1900) + ' Post ID: ' + id };
}

/** 海外の投稿。post は decideOverseas() が返したもの */
export function composeOverseas(post, now) {
  const level = post.level, id = hid('ov|' + post.items.map(i => i.key + ':' + i.sev).sort().join('|') + '|' + Math.floor(now / 108e5)), as = 'As of ' + whenUtc(now), i0 = post.items[0], glyph = h => HAZARD[h][1];
  const orgs = uniq(post.items.map(i => i.org)), via = post.items.some(i => i.via), srcOf = room => 'Source: ' + (orgs.length === 1 && glen(orgs[0]) <= room ? orgs[0] : orgs.length === 1 ? 'national authority' : 'national authorities') + (via ? ' via WMO' : '') + '. Automated; follow local authorities.';
  let card, title, short, alt, nation = '';
  if (post.type === 'quake') {
    nation = flag(placeCountry(i0.place));
    const when = 'Occurred ' + whenUtc(i0.time), facts = [['Location', i0.place], i0.depth != null && ['Depth', 'About ' + i0.depth + ' km']].filter(Boolean), say = i0.tsunami ? 'If you are near the coast, check official tsunami information now.' : '';
    title = (i0.up ? 'Update – ' : '') + i0.label + ' – ' + i0.place;
    card = { ...common(id, level, 'eq'), kind: 'Earthquake', hero: i0.label.replace(' earthquake', ''), facts, text: say, when, issuer: i0.org, update: i0.up };
    short = assemble(title + '\n' + scaleLine(level) + '\n' + when, room => glen(say) <= room ? say : '', srcOf(40), ['Earthquake', 'DisasterAlert']);
    alt = [title, facts[1] && facts[1].join(': '), say.replace(/\.$/, ''), scaleLine(level), when + ', ' + i0.org].filter(Boolean).join('. ') + '.';
  } else if (post.type === 'country') {
    nation = flag(i0.c); const nm = country(i0.c), by = new Map(); for (const i of post.items) by.set(i.label, uniq([...(by.get(i.label) || []), ...i.areas])); const labels = [...by.keys()], up = post.items.every(i => i.up);
    title = nm + ': ' + (up ? 'Update – ' : '') + (listFit(labels, 90) || cut(labels[0], 110));
    const facts = [...by].map(([l, a]) => [l, a]), full = facts.map(([l, a]) => (facts.length > 1 ? l + ': ' : 'Areas: ') + a.join('; ')).filter((s, k) => facts[k][1].length);
    card = { ...common(id, level, glyph(i0.h)), kind: labels.length === 1 && [...labels[0]].length < 40 ? labels[0] : labels.length === 1 ? 'Official warning' : labels.length + ' hazards', hero: nm, when: as, issuer: orgs.join(', ') + (via ? ' (via WMO)' : ''), update: up,
      chips: labels.length === 1 && [...labels[0]].length >= 40 ? labels[0] : '', facts: labels.length > 1 ? facts.map(([l, a]) => [cut(l, 34), a.length ? listFit(a, 90) || cut(a[0], 90) : 'See the official source']) : null, text: labels.length === 1 ? listFit(facts[0][1], 330, 'more', '; ') : '' };
    short = assemble(title + '\n' + scaleLine(level) + '\n' + as, room => labels.length === 1 ? (facts[0][1].length ? 'Areas: ' + (listFit(facts[0][1], room - 7, 'more', '; ') || cut(facts[0][1][0], room - 7)) : '') : listFit(full, room, 'more', '\n'), srcOf(60), [nm, i0.h === 'other' ? '' : HAZARD[i0.h][0].split(' / ')[0], 'DisasterAlert']);
    alt = title + '. ' + full.join('. ') + (full.length ? '. ' : '') + scaleLine(level) + '. ' + as + '. Source: ' + orgs.join(', ') + (via ? ' (via WMO Severe Weather Information Centre)' : '') + '.';
  } else {
    const by = new Map(); for (const i of post.items) { const o = by.get(i.c) || { l: new Map(), org: i.org }; by.set(i.c, o); o.l.set(i.label, uniq([...(o.l.get(i.label) || []), ...(i.c === 'US' ? i.areas : [])])); }
    const cs = [...by].sort((a, b) => b[1].l.size - a[1].l.size || country(a[0]).localeCompare(country(b[0]))), ln = ([c, o]) => [country(c), [...o.l].map(([l, a]) => l + (a.length ? ' (' + a.join(', ') + ')' : ''))], n = cs.length;
    title = 'New warnings in ' + n + ' countries/regions';
    card = { ...common(id, level, 'warn'), kind: 'New warnings', hero: String(n), heroSub: 'countries and regions', rows: cs.map(x => [...ln(x), flag(x[0])]).map(([k, v, f]) => ({ k, f, v: cap(v.map(x => k === 'Canada' ? x : x.replace(/ warning\b/i, '').split(' / ')[0].toLowerCase().replace(/\([^)]*\)/g, '').trim()).join(', ')) })), when: as, issuer: 'National authorities' + (via ? ' (via WMO)' : '') };
    const brief = cs.map(([c, o]) => flag(c) + ' ' + country(c) + ': ' + [...o.l.keys()].map(l => c === 'CA' ? l : l.replace(/ warning$/i, '').split(' / ')[0].toLowerCase()).join(', '));
    short = assemble(title + '\n' + scaleLine(level) + '\n' + as, room => (glen(brief.join('\n')) <= room ? brief.join('\n') : listFit(cs.map(([c, o]) => flag(c) + ' ' + country(c) + ' (' + (c === 'CA' ? 'alert' : [...o.l.keys()][0].replace(/ warning$/i, '').split(' / ')[0].toLowerCase()) + ([...o.l.keys()].length > 1 ? ' etc.' : '') + ')'), room)), srcOf(0), ['DisasterAlert']);
    alt = title + '. ' + cs.map(x => { const [k, v] = ln(x); return k + ': ' + v.join(', ') + ' [' + x[1].org + ']'; }).join('; ') + '. ' + scaleLine(level) + '. ' + as + (via ? '. Collected via the WMO Severe Weather Information Centre' : '') + '.';
  }
  return { id, link: siteLink(new Set(post.items.map(i => i.c)).size === 1 || post.type === 'quake' ? post.items.map(placeOf) : []), card: { ...card, nation }, title, short: (nation ? nation + ' ' : '') + short, shortAlt: cut(alt, 1900) + ' Post ID: ' + id };
}
