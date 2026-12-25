// このファイルは tools/sync-site-core.mjs が、サイト本体（ひなんウォッチ）から取り出して作ったものです。
// 手で書き換えないでください。サイトの判定を変えたときは、もう一度 sync-site-core.mjs を実行します。
// 取り出した内容の指紋: 18c461f8f9be1453
import { DOMParser } from '@xmldom/xmldom';

const Core = (() => {
  // 都道府県（JISコード順）と県庁所在地のおおよその位置
  const PREFS = [['北海道',43.06,141.35],['青森県',40.82,140.74],['岩手県',39.70,141.15],['宮城県',38.27,140.87],['秋田県',39.72,140.10],['山形県',38.24,140.36],['福島県',37.75,140.47],['茨城県',36.34,140.45],['栃木県',36.57,139.88],['群馬県',36.39,139.06],['埼玉県',35.86,139.65],['千葉県',35.61,140.12],['東京都',35.69,139.69],['神奈川県',35.45,139.64],['新潟県',37.90,139.02],['富山県',36.70,137.21],['石川県',36.59,136.63],['福井県',36.07,136.22],['山梨県',35.66,138.57],['長野県',36.65,138.18],['岐阜県',35.39,136.72],['静岡県',34.98,138.38],['愛知県',35.18,136.91],['三重県',34.73,136.51],['滋賀県',35.00,135.87],['京都府',35.02,135.76],['大阪府',34.69,135.52],['兵庫県',34.69,135.18],['奈良県',34.69,135.83],['和歌山県',34.23,135.17],['鳥取県',35.50,134.24],['島根県',35.47,133.05],['岡山県',34.66,133.93],['広島県',34.40,132.46],['山口県',34.19,131.47],['徳島県',34.07,134.56],['香川県',34.34,134.04],['愛媛県',33.84,132.77],['高知県',33.56,133.53],['福岡県',33.61,130.42],['佐賀県',33.25,130.30],['長崎県',32.74,129.87],['熊本県',32.79,130.74],['大分県',33.24,131.61],['宮崎県',31.91,131.42],['鹿児島県',31.56,130.56],['沖縄県',26.21,127.68]];
  // 発表官署（気象台・測候所）のおおよその位置と、属する都道府県の番号
  const OFFICES = {稚内:[45.42,141.68,0],旭川:[43.77,142.37,0],網走:[44.02,144.28,0],札幌:[43.06,141.33,0],釧路:[42.98,144.38,0],帯広:[42.92,143.21,0],室蘭:[42.31,140.97,0],函館:[41.82,140.75,0],青森:[40.82,140.77,1],盛岡:[39.70,141.17,2],仙台:[38.26,140.90,3],秋田:[39.72,140.10,4],山形:[38.25,140.35,5],福島:[37.76,140.47,6],水戸:[36.38,140.47,7],宇都宮:[36.55,139.87,8],前橋:[36.40,139.06,9],熊谷:[36.15,139.38,10],銚子:[35.74,140.86,11],東京:[35.69,139.75,12],横浜:[35.44,139.65,13],新潟:[37.89,139.02,14],富山:[36.71,137.20,15],金沢:[36.59,136.63,16],福井:[36.06,136.22,17],甲府:[35.67,138.55,18],長野:[36.66,138.19,19],岐阜:[35.40,136.76,20],静岡:[34.98,138.40,21],名古屋:[35.17,136.97,22],津:[34.73,136.52,23],彦根:[35.28,136.24,24],京都:[35.01,135.73,25],大阪:[34.68,135.52,26],神戸:[34.70,135.21,27],奈良:[34.69,135.83,28],和歌山:[34.23,135.16,29],鳥取:[35.49,134.24,30],松江:[35.46,133.07,31],岡山:[34.66,133.92,32],広島:[34.40,132.46,33],下関:[33.95,130.93,34],徳島:[34.07,134.57,35],高松:[34.32,134.05,36],松山:[33.84,132.78,37],高知:[33.57,133.55,38],福岡:[33.58,130.38,39],佐賀:[33.27,130.31,40],長崎:[32.73,129.87,41],熊本:[32.81,130.71,42],大分:[33.24,131.62,43],宮崎:[31.94,131.41,44],鹿児島:[31.56,130.55,45],名瀬:[28.38,129.50,45],沖縄:[26.21,127.69,46],南大東島:[25.83,131.23,46],宮古島:[24.79,125.28,46],石垣島:[24.34,124.16,46]};
  const REGIONS = [['北海道地方',43.4,142.8],['東北地方',39.5,140.8],['関東甲信地方',36.0,139.3],['北陸地方',36.9,137.5],['東海地方',35.0,137.3],['近畿地方',34.8,135.6],['中国地方',34.9,133.0],['四国地方',33.7,133.5],['九州北部地方',33.3,130.6],['九州南部',31.8,130.9],['奄美地方',28.4,129.5],['沖縄地方',26.3,127.8]];
  const J = 'https://www.jma.go.jp/bosai/';
  const QURL = J + 'map.html#contents=earthquake_map';
  let VOLC = [];   // [{name, lat, lon}] 気象庁の火山一覧から起動時に読み込む

  const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
  const iso = s => !s ? NaN : Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z');   // 時差の書かれていない時刻はUTCとして読む

  function setVolcanoes(list) {
    VOLC = (list || []).map(v => ({ name: v.name_jp, lat: +(v.latlon || [])[0], lon: +(v.latlon || [])[1] })).filter(v => v.name && !isNaN(v.lat) && !isNaN(v.lon));
  }

  /* ---- 気象庁 地震情報一覧(JSON) ---- */
  function parseQuakes(list) {
    const PRI = { '震源・震度情報': 3, '遠地地震に関する情報': 3, '顕著な地震の震源要素更新のお知らせ': 2, '震源に関する情報': 2, '震度速報': 1 };
    const SV = { '7': 5, '6+': 5, '6-': 4, '5+': 4, '5-': 3, '4': 2, '3': 2 };
    const groups = new Map(), out = [];
    for (const e of list || []) {
      if (!e || !e.ttl) continue;
      if (e.ttl in PRI) { const k = e.eid || e.ctt; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); continue; }
      const tm = Date.parse(e.rdt || e.at); if (isNaN(tm)) continue;   // 南海トラフ・後発地震注意情報など
      out.push({ id: 'jmaq:' + hash([e.ttl, e.eid, e.ser, e.ctt].join('|')), type: 'kind', cat: 'eq', sev: /臨時/.test(e.ttl) ? 4 : /注意情報/.test(e.ttl) ? 3 : 1, region: 'jp', kind: e.ttl, place: '', time: tm, url: QURL, source: 'jma' });
    }
    for (const [eid, arr] of groups) {
      arr.sort((a, b) => (PRI[b.ttl] - PRI[a.ttl]) || String(b.ctt).localeCompare(String(a.ctt)));
      const pick = f => { for (const e of arr) { const v = f(e); if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) return v; } return ''; };
      const top = arr[0], anm = pick(e => e.anm), cod = pick(e => e.cod), mag = pick(e => e.mag), maxi = pick(e => e.maxi), int = pick(e => e.int);
      const time = Date.parse(pick(e => e.at) || top.rdt); if (isNaN(time)) continue;
      let lat = null, lon = null, depth = null;
      const m = String(cod).match(/^([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)([+-]\d+)?/);
      if (m) { lat = +m[1]; lon = +m[2]; if (m[3] != null) depth = Math.abs(+m[3]) / 1000; }
      else if (Array.isArray(int) && int[0]) { const p = PREFS[(+int[0].code) - 1]; if (p) { lat = p[1]; lon = p[2]; } }
      const far = top.ttl === '遠地地震に関する情報';
      let sev = SV[maxi] || 1; if (!maxi && +mag >= 7.5) sev = 3; else if (!maxi && +mag >= 6.5) sev = 2;
      out.push({ id: 'jmaq:' + eid, rev: [top.ttl, top.ctt, maxi, mag].join('|'), type: 'quake', cat: 'eq', sev, region: far ? 'world' : 'jp', anm, en_anm: String(pick(e => e.en_anm)).replace(/\s+/g, ' ').trim(), mag: (mag && !isNaN(+mag)) ? mag : '', maxi, far, ttl: top.ttl, depth, epi: !!m, cityInt: Object.fromEntries((Array.isArray(int) ? int : []).flatMap(x => (x.city || []).map(c => [String(c.code).slice(0, 5), c.maxi]))), prefSev: Object.fromEntries((Array.isArray(int) ? int : []).map(x => [+x.code - 1, SV[x.maxi] || 1]).filter(v => v[0] >= 0 && v[0] < 47)), prefs: Array.isArray(int) ? int.map(x => +x.code - 1).filter(n => n >= 0 && n < 47) : [], kind: '', place: '', time, lat, lon, url: QURL, source: 'jma' });
    }
    return out;
  }

  /* ---- 気象庁 防災情報XML（Atomフィード） ---- */
  function classify(t, head, body) {
    const all = head + ' ' + body, lifted = /解除/.test(body);
    if (/津波/.test(t)) {
      let sev = /津波情報|津波観測/.test(t) ? 2 : 1;
      const w = all.replace(/大津波警報・津波警報・津波注意報|津波警報・注意報・予報|津波警報・注意報|津波警報等/g, '');
      if (!lifted) { if (/大津波警報/.test(w)) sev = 5; else if (/津波警報/.test(w)) sev = 4; else if (/津波注意報/.test(w)) sev = 3; }
      return { cat: 'tsunami', sev, url: J + 'map.html#contents=tsunami' };
    }
    if (/降灰予報（定時）/.test(t)) return { cat: 'ash', sev: 1, url: J + 'map.html#contents=volcano' };
    if (/噴火|火山|降灰|噴煙/.test(t)) {
      let sev = 1;
      if (/噴火速報/.test(t)) sev = 3;
      else if (/噴火警報/.test(t)) {
        sev = /レベル[５5]|特別警報/.test(all) ? 5 : /レベル[４4]|居住地域/.test(all) ? 4 : /レベル[３3]|入山規制|入山危険/.test(all) ? 3 : /レベル[２2]|火口周辺/.test(all) ? 2 : 1;
        if (/引下げ|解除/.test(all) && sev > 2) sev = 2;
      } else if (/火山観測報|降灰予報/.test(t) || /臨時/.test(all)) sev = 2;
      return { cat: 'volcano', sev, url: J + 'map.html#contents=volcano' };
    }
    if (/地震/.test(t)) return { cat: 'eq', sev: /長周期/.test(t) ? 2 : 1, url: QURL };
    if (/土砂災害警戒情報/.test(t)) return { cat: 'rain', sev: lifted && (/全警戒解除/.test(all) || !/発表|厳重/.test(body)) ? 1 : 4, url: J + 'warning/' };
    if (/洪水予報/.test(t)) {   // 発表の名前（○○川氾濫警戒情報 など）で決める。本文の「氾濫危険水位に到達する見込み」などの言い回しで高く出さない
      const m = (head.match(/氾濫(注意|警戒|危険|発生)情報/) || all.match(/氾濫(注意|警戒|危険|発生)情報/) || [])[1];
      return { cat: 'rain', sev: lifted ? 1 : m ? { 注意: 2, 警戒: 3, 危険: 4, 発生: 5 }[m] : /氾濫発生/.test(all) ? 5 : /氾濫危険/.test(all) ? 4 : /氾濫警戒/.test(all) ? 3 : /氾濫注意/.test(all) ? 2 : 1, url: J + 'warning/' };
    }
    if (/顕著な大雨/.test(t)) return { cat: 'rain', sev: 4, url: J + 'warning/' };
    if (/記録的短時間大雨/.test(t)) return { cat: 'rain', sev: 4, url: J + 'warning/' };
    if (/竜巻/.test(t)) return { cat: 'tornado', sev: 2, url: J + 'warning/' };
    if (/熱中症/.test(t)) return { cat: 'heat', sev: /特別警戒/.test(all) ? 4 : 2, url: J + 'information/' };
    if (/海上警報|海上予報/.test(t)) return { cat: 'marine', sev: /台風|暴風/.test(all) ? 3 : 2, url: J + 'warning/' };
    if (/警報|注意報/.test(t)) {
      // 「特別警報を解除」「特別警報から警報へ切替」のように、引き下げを伝える文は特別警報として数えない
      const sens = all.replace(/特別警報・警報・注意報/g, '').split('。'), down = s => /特別警報(?:を|は|から)[^。]*?(?:解除|警報(?:に|へ|への)\s*切り?替)/.test(s);
      const sev = sens.some(s => /特別警報|最大級の警戒/.test(s) && !down(s)) ? 5 : sens.some(s => /危険警報/.test(s) && !/危険警報(?:を|は|から)[^。]*?(?:解除|警報(?:に|へ|への)\s*切り?替)/.test(s)) ? 4 : /警戒/.test(body) ? 3 : /注意/.test(body.replace(/注意報/g, '')) ? 2 : 1;
      return { cat: 'warn', sev, url: J + 'warning/' };
    }
    const cat = /台風/.test(t + head) ? 'typhoon' : /大雨|洪水|土砂|線状降水帯/.test(head) ? 'rain' : 'wxinfo';
    return { cat, sev: /特別警報|危険警報/.test(body) ? 3 : /警戒/.test(body) || cat === 'typhoon' ? 2 : 1, url: cat === 'typhoon' ? J + 'map.html#contents=typhoon' : J + 'information/' };
  }
  // 発表の文面から、動きで示す現象（雨・雪・風・雷・波・竜巻）と、その危険レベルを読み取る
  function effects(cat, sev, text) {
    const out = {}, put = (k, lv) => { if (lv > (out[k] || 0)) out[k] = lv; };
    if (cat === 'warn') {
      for (const sen of text.split('。')) {
        if (!sen || /解除/.test(sen)) continue;
        const lv = /特別警報|最大級/.test(sen) ? 5 : /危険警報/.test(sen) ? 4 : /警戒/.test(sen) ? 3 : /注意/.test(sen) ? 2 : 0;
        if (!lv) continue;
        if (/大雨|洪水|浸水|土砂|氾濫/.test(sen)) put('rain', lv);
        if (/大雪|暴風雪|風雪|着雪|なだれ/.test(sen)) put('snow', lv);
        if (/暴風|強風|風雪/.test(sen)) put('wind', lv);
        if (/高波|波浪|高潮/.test(sen)) put('wave', lv);
        if (/雷/.test(sen)) put('thunder', lv);
      }
    } else if (cat === 'rain' && sev >= 2) put('rain', sev);
    else if (cat === 'tornado') put('tornado', 2);
    return out;
  }
  // 位置（緯度・経度）と都道府県の番号を、火山名・発表官署・見出しから求める
  function locate(cat, author, head, content) {
    const key = author.replace(/(地方気象台|管区気象台|気象台|測候所)$/, ''), off = OFFICES[key];
    let pref = PREFS.findIndex(p => head.includes(p[0])); if (pref < 0) pref = off ? off[2] : null;
    if (cat === 'volcano' || cat === 'ash') {
      let best = null;
      for (const v of VOLC) if (content.includes(v.name) && (!best || v.name.length > best.name.length)) best = v;
      if (best) return { ll: [best.lat, best.lon], pref: null };
    }
    if (off) return { ll: off, pref };
    if (cat === 'marine') for (const k in OFFICES) if (head.startsWith(k)) return { ll: OFFICES[k], pref: OFFICES[k][2] };
    if (pref != null) return { ll: [PREFS[pref][1], PREFS[pref][2]], pref };
    for (const r of REGIONS) if (head.includes(r[0])) return { ll: [r[1], r[2]], pref: null };
    return { ll: null, pref: null };
  }
  function parseAtom(xml) {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const raw = Array.from(doc.getElementsByTagName('entry')).map(e => {
      const g = n => { const x = e.getElementsByTagName(n)[0]; return x ? x.textContent.trim() : ''; };
      return { title: g('title'), content: g('content'), time: Date.parse(g('updated')), xml: g('id'), author: g('name') };
    }).filter(r => r.title && !isNaN(r.time));
    // 気象警報は同じ発表が新旧の電文形式で重複して載る。従来形式がある間はそちらを使う
    const hasLegacyWarn = raw.some(r => r.title === '気象特別警報・警報・注意報' || /警報・注意報（Ｈ２７）/.test(r.title));
    const items = [], r06 = []; let eqStamp = 0;
    for (const r of raw) {
      if (/^(震度速報|震源|顕著な地震|遠地地震|南海トラフ|北海道・三陸沖後発地震)/.test(r.title)) { eqStamp = Math.max(eqStamp, r.time); continue; }  // 地震情報一覧(JSON)で扱う
      const isR06 = /警報・注意報（Ｒ０６）/.test(r.title), hidden = hasLegacyWarn && /（Ｒ０６）/.test(r.title); if (hidden && !isR06) continue;
      const m = r.content.match(/^【([^】]*)】\s*([\s\S]*)$/);
      const head = m ? m[1].replace(/\s+/g, ' ').trim() : '', text = m ? m[2].trim() : r.content;
      const c = classify(r.title, head, text); if (isR06 && c.cat === 'warn' && c.sev < 4 && /厳重に警戒/.test(text)) c.sev = 4;   // 新しい形式の見出しは、危険警報を「厳重に警戒」と書く
      const loc = locate(c.cat, r.author, head, r.content);
      const kind = r.title.replace(/（[ＨＲ][０-９]+）/g, '').replace(/[a-z]$/, '');   // 電文形式の版を示す記号は表示しない
      (hidden ? r06 : items).push({ hz: isR06 ? (r.title.match(/（Ｒ０６）（([^）]*)）/) || [])[1] || '' : '', id: 'jma:' + hash(r.xml), dupKey: r.author + '|' + r.content, type: 'atom', lang: 'ja', cat: c.cat, sev: c.sev, region: 'jp', head, text, kind, fx: effects(c.cat, c.sev, text), pref: loc.pref, place: r.author, time: r.time, lat: loc.ll ? loc.ll[0] : null, lon: loc.ll ? loc.ll[1] : null, url: c.url, raw: r.xml, source: 'jma' });
    }
    items.eqStamp = eqStamp; items.r06 = r06;   // r06：一覧には出さない新しい形式の警報。市区町村別のレベルを決めるのに使う
    return items;
  }

  /* ---- 津波警報・注意報・予報の電文本体：予報区ごとの発表を県に割り当てる ---- */
  // 県名で始まらない予報区の対応（複数の県にまたがる予報区は、その全部に割り当てる）
  const TSU_AREA = { 'オホーツク海沿岸': [0], '陸奥湾': [1], '東京湾内湾': [11, 12, 13], '伊豆諸島': [12], '小笠原諸島': [12], '相模湾・三浦半島': [13], '佐渡': [14], '伊勢・三河湾': [22, 23], '淡路島南部': [27], '隠岐': [31], '有明・八代海': [39, 40, 41, 42, 45], '壱岐・対馬': [41], '種子島・屋久島地方': [45], '奄美群島・トカラ列島': [45], '沖縄本島地方': [46], '大東島地方': [46], '宮古島・八重山地方': [46] };
  function parseTsunami(xml) {
    const doc = new DOMParser().parseFromString(xml, 'application/xml'), fc = doc.getElementsByTagName('Forecast')[0], out = {};
    if (!fc) return out;
    const name = (el, tag) => { const x = el && el.getElementsByTagName(tag)[0], n = x && x.getElementsByTagName('Name')[0]; return n ? n.textContent.trim() : ''; };
    for (const item of Array.from(fc.getElementsByTagName('Item'))) {
      const area = name(item, 'Area'), kind = name(item, 'Kind');
      const lv = /解除|なし/.test(kind) ? 0 : /大津波警報/.test(kind) ? 5 : /津波警報/.test(kind) ? 4 : /津波注意報/.test(kind) ? 3 : /津波予報/.test(kind) ? 1 : 0;
      if (!lv || !area) continue;
      let ps = TSU_AREA[area];
      if (!ps) { const i = PREFS.findIndex(q => area.startsWith(q[0])); ps = i >= 0 ? [i] : []; }
      for (const q of ps) out[q] = Math.max(out[q] || 0, lv);
    }
    return out;
  }

  /* ---- 世界 ---- */
  function parseUsgs(j) {
    return ((j && j.features) || []).map(f => {
      const p = f.properties || {}, c = (f.geometry || {}).coordinates || [];
      if (/Japan/i.test(p.place || '')) return null;   // 日本付近は気象庁の情報と重なるため除く
      const mag = +p.mag; let sev = mag >= 8 ? 5 : mag >= 7.5 ? 4 : mag >= 6.5 ? 3 : mag >= 5.5 ? 2 : 1;
      if (p.alert === 'red') sev = 5; else if (p.alert === 'orange') sev = Math.max(sev, 4);
      return { id: 'usgs:' + f.id, lang: 'en', cat: 'eq', sev, region: 'world', title: p.title || ('M ' + p.mag + ' - ' + p.place), parts: [c[2] != null ? ['depth', Math.round(c[2])] : null, p.tsunami ? ['tsunamiNote'] : null], kind: '世界の地震', epi: true, place: '', time: +p.time, lat: +c[1], lon: +c[0], url: p.url, source: 'USGS' };
    }).filter(x => x && !isNaN(x.time));
  }
  function parseGdacs(j) {
    const MAP = { EQ: 'eq', TC: 'typhoon', FL: 'rain', VO: 'volcano', DR: 'heat', WF: 'wildfire' };
    const NAME = { EQ: ['c_eq'], TC: ['gd_TC'], FL: ['gd_FL'], VO: ['gd_VO'], DR: ['gd_DR'], WF: ['c_wildfire'] };
    const now = Date.now();
    return ((j && j.features) || []).map(f => {
      const p = f.properties || {}, c = (f.geometry || {}).coordinates || [];
      if (!MAP[p.eventtype]) return null;
      if (p.eventtype === 'EQ' && /Japan/i.test(p.country || '')) return null;
      let time = p.eventtype === 'EQ' ? iso(p.fromdate) : (iso(p.todate) || iso(p.datemodified));
      if (!(time <= now)) time = Math.min(iso(p.datemodified) || now, now);
      const sevtxt = (p.severitydata && p.severitydata.severitytext) || '';
      return { id: 'gdacs:' + p.eventtype + p.eventid, lang: 'en', cat: MAP[p.eventtype], sev: { Red: 5, Orange: 3, Green: 1 }[p.alertlevel] || 1, epi: p.eventtype === 'EQ', region: 'world', title: p.name || p.eventname || p.eventtype, parts: [['gdacsLevel', NAME[p.eventtype], p.alertlevel], sevtxt, p.country], kind: '世界の大規模災害', place: '', time, lat: isNaN(+c[1]) ? null : +c[1], lon: isNaN(+c[0]) ? null : +c[0], url: p.url && p.url.report, source: 'GDACS' };
    }).filter(Boolean);
  }
  function parseEonet(j) {
    const MAP = { wildfires: 'wildfire', severeStorms: 'typhoon', volcanoes: 'volcano', floods: 'rain', landslides: 'rain', drought: 'heat', tempExtremes: 'heat', earthquakes: 'eq', manmade: 'manmade', dustHaze: 'wxinfo', snow: 'wxinfo' };
    return ((j && j.events) || []).map(e => {
      const cid = ((e.categories || [])[0] || {}).id, cat = MAP[cid];
      if (!cat || /^Prescribed Fire/i.test(e.title || '')) return null;   // 計画的な火入れは除く
      const g = (e.geometry || [])[(e.geometry || []).length - 1]; if (!g) return null;
      let c = g.coordinates; while (Array.isArray(c) && Array.isArray(c[0])) c = c[0];
      const mag = g.magnitudeValue != null ? g.magnitudeValue + ' ' + (g.magnitudeUnit || '') : '';
      return { id: 'eonet:' + e.id, lang: 'en', cat, sev: cid === 'severeStorms' ? 2 : 1, region: 'world', title: e.title, parts: [((e.categories || [])[0] || {}).title, mag], kind: '衛星観測イベント', place: '', time: Date.parse(g.date), lat: c ? +c[1] : null, lon: c ? +c[0] : null, url: ((e.sources || [])[0] || {}).url || e.link, source: 'NASA EONET' };
    }).filter(x => x && !isNaN(x.time));
  }
  function parseWho(j) {
    return ((j && j.value) || []).map(v => ({ id: 'who:' + (v.DonId || v.ItemDefaultUrl), lang: 'en', cat: 'epidemic', sev: 2, region: 'world', title: v.Title, parts: [['whoBody']], kind: '', place: '', time: Date.parse(v.PublicationDate), lat: null, lon: null, url: 'https://www.who.int/emergencies/disease-outbreak-news/item' + (v.ItemDefaultUrl || ''), source: 'WHO' })).filter(x => x.title && !isNaN(x.time));
  }
  function parseSwpc(arr) {
    return (arr || []).map(a => {
      const msg = a.message || '', lines = msg.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      const head = lines.find(l => /^(ALERT|WARNING|WATCH|SUMMARY|EXTENDED WARNING|CONTINUED ALERT|CANCEL [A-Z ]+):/.test(l)) || lines[3] || a.product_id;
      const serial = (msg.match(/Serial Number:\s*(\d+)/) || [])[1] || '';
      const time = Date.parse(String(a.issue_datetime).trim().replace(' ', 'T') + 'Z');
      const sev = /^CANCEL/.test(head) ? 1 : /\b[GSR]5\b/.test(head) ? 4 : /\b[GSR]4\b|X\d/.test(head) ? 3 : /\b[GSR]3\b/.test(head) ? 2 : 1;
      const at = lines.indexOf(head);
      return { id: 'swpc:' + a.product_id + ':' + serial + ':' + time, lang: 'en', cat: 'space', sev, region: 'world', title: head, parts: lines.slice(at + 1, at + 4), kind: '', place: '', time, lat: null, lon: null, url: 'https://www.swpc.noaa.gov/', source: 'NOAA SWPC' };
    }).filter(x => !isNaN(x.time));
  }
  // Wikipedia「Portal:Current events」の1日分。人為災害（紛争・事件・事故）を含む世界の出来事
  function parseWiki(wikitext, y, mo, d) {
    const SEC = { 'Armed conflicts and attacks': 'conflict', 'Disasters and accidents': 'accident', 'Law and crime': 'crime', 'Health and environment': 'epidemic' };
    const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozens: 24, hundreds: 200, thousands: 2000 };
    const N = '([\\d,]+|' + Object.keys(NUM).join('|') + ')';
    const RES = [new RegExp(N + '\\s+(?:[\\w-]+\\s+){0,4}?(?:are |were |is |was |have been )?(?:killed|dead|die|dies|died)', 'i'), new RegExp('killing\\s+(?:at least\\s+|more than\\s+|over\\s+)?' + N, 'i'), new RegExp('death toll[^.]*?\\b(?:to|at)\\s+(?:at least\\s+|more than\\s+|over\\s+)?' + N, 'i')];
    const deaths = s => { let n = 0; for (const re of RES) { const m = s.match(re); if (m) { const w = m[1].toLowerCase(); n = Math.max(n, NUM[w] || parseInt(w.replace(/,/g, ''), 10) || 0); } } return n; };
    const kindOf = s => /wildfire|bushfire|forest fire/i.test(s) ? 'wildfire' : /earthquake|aftershock/i.test(s) ? 'eq' : /tsunami/i.test(s) ? 'tsunami' : /volcan|erupt/i.test(s) ? 'volcano' : /flood|landslide|mudslide|rainfall|monsoon/i.test(s) ? 'rain' : /cyclone|typhoon|hurricane|tropical storm|\bstorm/i.test(s) ? 'typhoon' : /tornado/i.test(s) ? 'tornado' : /heat ?wave|drought/i.test(s) ? 'heat' : /\bfire\b|blaze|explosion|explode/i.test(s) ? 'fire' : 'accident';
    const clean = s => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\{\{[^{}]*\}\}/g, '').replace(/\[https?:\/\/[^\]]*\]/g, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/'{2,}/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const time = Math.min(Date.UTC(y, mo - 1, d, 12), Date.now());
    let cat = null; const stack = [], out = [];
    for (const line of String(wikitext || '').split('\n')) {
      if (!line.startsWith('*')) { const h = line.match(/^'''(.+?)'''\s*$/) || line.match(/^;\s*(.+?)\s*$/); if (h) { cat = SEC[h[1]] || null; stack.length = 0; } continue; }
      if (!cat) continue;
      const depth = line.match(/^\*+/)[0].length, rest = line.slice(depth);
      const url = (rest.match(/\[(https?:\/\/[^\s\]]+)/) || [])[1], text = clean(rest);
      if (!text) continue;
      if (!url) { stack[depth - 1] = text; stack.length = depth; continue; }   // 話題の見出し行
      const topic = stack.slice(0, depth - 1).filter(Boolean).pop(), n = deaths(text);
      out.push({ id: 'wiki:' + hash(url), lang: 'en', cat: cat === 'accident' ? kindOf(text) : cat, sev: n >= 1000 ? 5 : n >= 100 ? 4 : n >= 10 ? 3 : n >= 1 ? 2 : 1, region: 'world', title: text, parts: topic ? [['related', topic]] : [], kind: '世界の出来事（英語）', place: '', time, dateOnly: true, lat: null, lon: null, url, source: 'Wikipedia' });
    }
    return out;
  }
  return { PREFS, hash, setVolcanoes, parseQuakes, parseAtom, parseTsunami, parseUsgs, parseGdacs, parseEonet, parseWho, parseSwpc, parseWiki, classify };
})();

const KIND = {
  '気象特別警報・警報・注意報': ['Weather warning / advisory', '气象特别警报・警报・注意报', '氣象特別警報・警報・注意報', '기상 특별경보・경보・주의보'],
  '気象警報・注意報': ['Weather warning / advisory', '气象警报・注意报', '氣象警報・注意報', '기상 경보・주의보'],
  '府県気象情報': ['Prefectural weather bulletin', '府县气象信息', '府縣氣象資訊', '부현 기상 정보'], '府県気象解説情報': ['Prefectural weather bulletin', '府县气象解说信息', '府縣氣象解說資訊', '부현 기상 해설 정보'],
  '地方気象情報': ['Regional weather bulletin', '地方气象信息', '地方氣象資訊', '지방 기상 정보'], '地方気象解説情報': ['Regional weather bulletin', '地方气象解说信息', '地方氣象解說資訊', '지방 기상 해설 정보'],
  '全般気象情報': ['National weather bulletin', '全国气象信息', '全國氣象資訊', '전국 기상 정보'], '全般気象解説情報': ['National weather bulletin', '全国气象解说信息', '全國氣象解說資訊', '전국 기상 해설 정보'],
  '竜巻注意情報': ['Tornado advisory', '龙卷风注意信息', '龍捲風注意資訊', '토네이도 주의 정보'],
  '土砂災害警戒情報': ['Landslide alert information', '泥石流灾害警戒信息', '土石流災害警戒資訊', '토사재해 경계 정보'],
  '指定河川洪水予報': ['River flood forecast', '指定河流洪水预报', '指定河川洪水預報', '지정 하천 홍수 예보'],
  '記録的短時間大雨情報': ['Record-breaking short-term heavy rain', '记录性短时大雨信息', '記錄性短時間大雨資訊', '기록적 단시간 호우 정보'],
  '顕著な大雨に関する情報': ['Significant heavy rain (linear rainband)', '显著大雨信息（线状降水带）', '顯著大雨資訊（線狀降水帶）', '현저한 호우 정보(선상강수대)'],
  '早期天候情報': ['Early weather outlook', '早期天气信息', '早期天氣資訊', '조기 날씨 정보'],
  '熱中症警戒アラート': ['Heat stroke alert', '中暑警戒警报', '中暑警戒警報', '열사병 경계 경보'],
  '地方海上警報': ['Regional marine warning', '地方海上警报', '地方海上警報', '지방 해상 경보'], '全般海上警報': ['General marine warning', '全域海上警报', '全域海上警報', '전반 해상 경보'],
  '降灰予報（定時）': ['Ash fall forecast (scheduled)', '降灰预报（定时）', '降灰預報（定時）', '화산재 예보(정시)'], '降灰予報（速報）': ['Ash fall forecast (preliminary)', '降灰预报（速报）', '降灰預報（速報）', '화산재 예보(속보)'], '降灰予報（詳細）': ['Ash fall forecast (detailed)', '降灰预报（详细）', '降灰預報（詳細）', '화산재 예보(상세)'],
  '噴火警報・予報': ['Volcanic warning / forecast', '火山喷发警报・预报', '火山噴發警報・預報', '분화 경보・예보'], '噴火速報': ['Eruption notice', '火山喷发速报', '火山噴發速報', '분화 속보'],
  '火山の状況に関する解説情報': ['Volcanic activity commentary', '火山状况解说信息', '火山狀況解說資訊', '화산 상황 해설 정보'], '噴火に関する火山観測報': ['Volcanic observation report', '火山观测报告（喷发）', '火山觀測報告（噴發）', '분화 관련 화산 관측 보고'],
  '津波警報・注意報・予報': ['Tsunami warning / advisory / forecast', '海啸警报・注意报・预报', '海嘯警報・注意報・預報', '쓰나미 경보・주의보・예보'], '津波情報': ['Tsunami information', '海啸信息', '海嘯資訊', '쓰나미 정보'],
  '沖合の津波観測に関する情報': ['Offshore tsunami observation', '近海海啸观测信息', '近海海嘯觀測資訊', '먼바다 쓰나미 관측 정보'],
  '長周期地震動に関する観測情報': ['Long-period ground motion observation', '长周期地震动观测信息', '長週期地震動觀測資訊', '장주기 지진동 관측 정보'],
  '地震の活動状況等に関する情報': ['Seismic activity information', '地震活动状况信息', '地震活動狀況資訊', '지진 활동 상황 정보'], '地震回数に関する情報': ['Earthquake count information', '地震次数信息', '地震次數資訊', '지진 횟수 정보'],
  '震源・震度情報': ['Earthquake and seismic intensity information', '震源・震度信息', '震源・震度資訊', '진원・진도 정보'], '震度速報': ['Seismic intensity flash report', '震度速报', '震度速報', '진도 속보'],
  '震源に関する情報': ['Earthquake (epicenter) information', '震源信息', '震源資訊', '진원 정보'], '遠地地震に関する情報': ['Distant earthquake information', '远地地震信息', '遠地地震資訊', '원지 지진 정보'],
  '顕著な地震の震源要素更新のお知らせ': ['Hypocenter update for a notable earthquake', '显著地震震源要素更新通知', '顯著地震震源要素更新通知', '현저한 지진의 진원 요소 갱신 안내'],
  '南海トラフ地震関連解説情報': ['Nankai Trough earthquake commentary', '南海海槽地震相关解说信息', '南海海槽地震相關解說資訊', '난카이 해곡 지진 관련 해설 정보'],
  '南海トラフ地震臨時情報': ['Nankai Trough earthquake extra information', '南海海槽地震临时信息', '南海海槽地震臨時資訊', '난카이 해곡 지진 임시 정보'],
  '北海道・三陸沖後発地震注意情報': ['Hokkaido / Sanriku subsequent earthquake advisory', '北海道・三陆近海后发地震注意信息', '北海道・三陸外海後發地震注意資訊', '홋카이도・산리쿠 앞바다 후발 지진 주의 정보'],
  '世界の地震': ['Earthquake (worldwide)', '世界地震', '世界地震', '세계 지진'], '世界の大規模災害': ['Major disaster (GDACS)', '世界重大灾害', '世界重大災害', '세계 대규모 재해'],
  '衛星観測イベント': ['Satellite-observed event', '卫星观测事件', '衛星觀測事件', '위성 관측 이벤트'], '世界の出来事（英語）': ['Current events', '世界大事（英语）', '世界大事（英語）', '세계의 사건(영어)'], 'デモ': ['Demo', '演示', '示範', '데모']
};

const PREFN = [
  'Hokkaido,Aomori,Iwate,Miyagi,Akita,Yamagata,Fukushima,Ibaraki,Tochigi,Gunma,Saitama,Chiba,Tokyo,Kanagawa,Niigata,Toyama,Ishikawa,Fukui,Yamanashi,Nagano,Gifu,Shizuoka,Aichi,Mie,Shiga,Kyoto,Osaka,Hyogo,Nara,Wakayama,Tottori,Shimane,Okayama,Hiroshima,Yamaguchi,Tokushima,Kagawa,Ehime,Kochi,Fukuoka,Saga,Nagasaki,Kumamoto,Oita,Miyazaki,Kagoshima,Okinawa'.split(','),
  '北海道,青森县,岩手县,宫城县,秋田县,山形县,福岛县,茨城县,栃木县,群马县,埼玉县,千叶县,东京都,神奈川县,新潟县,富山县,石川县,福井县,山梨县,长野县,岐阜县,静冈县,爱知县,三重县,滋贺县,京都府,大阪府,兵库县,奈良县,和歌山县,鸟取县,岛根县,冈山县,广岛县,山口县,德岛县,香川县,爱媛县,高知县,福冈县,佐贺县,长崎县,熊本县,大分县,宫崎县,鹿儿岛县,冲绳县'.split(','),
  '北海道,青森縣,岩手縣,宮城縣,秋田縣,山形縣,福島縣,茨城縣,栃木縣,群馬縣,埼玉縣,千葉縣,東京都,神奈川縣,新潟縣,富山縣,石川縣,福井縣,山梨縣,長野縣,岐阜縣,靜岡縣,愛知縣,三重縣,滋賀縣,京都府,大阪府,兵庫縣,奈良縣,和歌山縣,鳥取縣,島根縣,岡山縣,廣島縣,山口縣,德島縣,香川縣,愛媛縣,高知縣,福岡縣,佐賀縣,長崎縣,熊本縣,大分縣,宮崎縣,鹿兒島縣,沖繩縣'.split(','),
  '홋카이도,아오모리현,이와테현,미야기현,아키타현,야마가타현,후쿠시마현,이바라키현,도치기현,군마현,사이타마현,지바현,도쿄도,가나가와현,니가타현,도야마현,이시카와현,후쿠이현,야마나시현,나가노현,기후현,시즈오카현,아이치현,미에현,시가현,교토부,오사카부,효고현,나라현,와카야마현,돗토리현,시마네현,오카야마현,히로시마현,야마구치현,도쿠시마현,가가와현,에히메현,고치현,후쿠오카현,사가현,나가사키현,구마모토현,오이타현,미야자키현,가고시마현,오키나와현'.split(',')
];

const SEVCOL = ['', '#687891', '#d99600', '#d3312a', '#7b2cbf', '#15171c'];
const TXT = {"appName":["ひなんウォッチ","Hinan Watch","Hinan Watch","Hinan Watch","Hinan Watch"],"sev1":["情報","Info","信息","資訊","정보"],"sev2":["注意","Advisory","注意","注意","주의"],"sev3":["警報級","Warning","警报级","警報級","경보급"],"sev4":["危険","Danger","危险","危險","위험"],"sev5":["最大級","Extreme","最高级","最高級","최고 수준"],"lv":["危険度{0}","Scale {0}","危险度{0}","危險度{0}","위험도 {0}"],"srcJma":["気象庁","JMA","日本气象厅","日本氣象廳","일본 기상청"],"depth":["深さ約{0}km","Depth approx. {0} km","深度约{0}公里","深度約{0}公里","깊이 약 {0}km"],"shallow":["ごく浅い","Very shallow","极浅","極淺","매우 얕음"],"maxInt":["最大震度{0}","Max. intensity {0} (JMA)","最大震度{0}","最大震度{0}","최대 진도 {0}"],"lower":["弱"," Lower","弱","弱","약"],"upper":["強"," Upper","强","強","강"],"epiUnknown":["震源を調査中","Epicenter under investigation","震源调查中","震源調查中","진원 조사 중"],"c_eq":["地震","Earthquake","地震","地震","지진"],"c_tsunami":["津波","Tsunami","海啸","海嘯","쓰나미"],"c_volcano":["火山","Volcano","火山","火山","화산"],"c_ash":["降灰予報（定時）","Ash fall forecast (scheduled)","降灰预报（定时）","降灰預報（定時）","화산재 예보(정시)"],"c_warn":["気象警報・注意報","Weather warnings / advisories","气象警报・注意报","氣象警報・注意報","기상 경보・주의보"],"c_rain":["大雨・洪水・土砂災害","Heavy rain, floods, landslides","大雨・洪水・泥石流灾害","大雨・洪水・土石流災害","호우・홍수・토사재해"],"c_typhoon":["台風・暴風雨","Typhoons & storms","台风・暴风雨","颱風・暴風雨","태풍・폭풍우"],"c_tornado":["竜巻・突風","Tornadoes & gusts","龙卷风・阵风","龍捲風・陣風","토네이도・돌풍"],"c_wxinfo":["気象情報（大雪・暴風など）","Weather bulletins (snow, wind, etc.)","气象信息（大雪、暴风等）","氣象資訊（大雪、暴風等）","기상 정보(대설・폭풍 등)"],"c_marine":["海上警報","Marine warnings","海上警报","海上警報","해상 경보"],"c_heat":["熱波・干ばつ","Heat & drought","热浪・干旱","熱浪・乾旱","폭염・가뭄"]};
const SPRITE = {"k-sai":{"viewBox":"0 0 1000 1000","body":"<path d=\"M208 25C179 78 125 155 74 219C141 293 200 372 230 430L375 379C346 333 294 271 241 217C279 170 319 124 358 61ZM486 25C454 76 397 149 342 211C413 282 476 358 508 413L652 362C622 319 568 260 513 210C553 165 595 121 638 62ZM765 25C729 78 665 155 603 219C684 293 756 372 793 430L937 376C902 330 841 269 780 217C824 171 871 126 918 65ZM186 446C159 521 110 593 49 639L171 722C238 665 282 580 314 497ZM766 456C743 524 700 611 661 669L794 706C833 653 883 574 927 492ZM405 414C393 641 387 774 27 842C58 875 95 936 109 976C328 928 439 851 498 747C567 879 682 951 899 980C916 938 952 874 982 842C703 821 604 721 561 513L568 414Z\"/>"},"k-eq":{"viewBox":"0 0 1000 1000","body":"<path d=\"M272 570V649H871V570ZM202 278V347H405V278ZM180 367V436H406V367ZM590 367V436H816V367ZM590 278V347H793V278ZM50 176V357H178V258H426V444H568V258H818V357H952V176H568V155H872V54H124V155H426V176ZM202 862 224 971C326 959 461 943 588 926L585 855C658 924 762 960 915 974C929 940 959 890 985 865C922 863 867 857 820 848C848 833 879 816 910 795L844 764H974V672H238C242 641 243 611 243 584V549H923V459H114V581C114 671 104 792 10 878C38 894 92 942 111 967C170 912 204 838 222 764H293V853ZM516 764C528 786 542 807 557 825L442 837V764ZM645 764H780C759 780 734 798 711 813C685 799 663 783 645 764Z\"/>"},"k-tsunami":{"viewBox":"0 0 1000 1000","body":"<path d=\"M83 135C138 166 222 213 261 241L346 123C303 97 217 55 164 29ZM22 408C78 438 164 484 203 512L287 391C243 365 156 324 102 300ZM39 879 169 965C221 864 272 753 317 645L203 558C151 678 86 802 39 879ZM572 283V401H487V283ZM348 149V407C348 553 341 760 244 900C279 913 341 950 367 972C388 942 405 907 419 871C446 901 480 948 495 976C564 949 627 910 683 861C740 908 806 946 883 974C903 936 945 879 977 850C902 828 837 796 781 755C844 669 892 563 921 435L830 397L805 401H715V283H798C789 311 780 337 772 357L898 391C926 334 957 248 978 168L871 144L848 149H715V24H572V149ZM594 529H748C730 578 706 621 678 660C644 620 616 576 594 529ZM479 588C508 651 542 708 583 759C537 795 485 824 428 846C456 765 471 674 479 588Z\"/>"},"k-volcano":{"viewBox":"0 0 1000 1000","body":"<path d=\"M766 268V755H573V56H419V755H235V271H85V964H235V905H766V961H918V268Z\"/>"},"k-ash":{"viewBox":"0 0 1000 1000","body":"<path d=\"M787 334C763 405 717 494 679 552L807 602C846 549 895 469 938 388ZM318 347C306 418 282 484 244 534C247 478 248 425 248 379V208H953V68H102V379C102 534 96 756 14 903C51 916 116 953 144 976C202 870 229 721 240 583L334 633C400 575 429 481 447 382ZM499 232C494 568 500 755 200 859C230 886 269 940 284 976C448 915 536 826 584 709C637 836 723 923 874 974C891 936 930 876 959 848C735 789 667 625 639 380L643 232Z\"/>"},"k-warn":{"viewBox":"0 0 1000 1000","body":"<path d=\"M194 709V770H811V709ZM194 628V689H811V628ZM41 532V607H960V532ZM226 454V515H776V454ZM180 790V975H317V960H679V975H823V790ZM317 892V858H679V892ZM123 154C103 192 68 232 17 262C39 276 73 310 88 333L105 320V420H317L321 448C354 449 385 448 404 445C425 443 445 435 461 416C479 393 488 341 494 230C518 247 544 268 558 282C571 272 583 260 596 247C610 269 625 290 643 309C600 330 548 346 490 357C511 378 544 425 555 449C620 432 677 410 725 380C779 416 842 443 915 460C931 429 963 384 988 360C923 349 864 331 815 307C845 273 869 232 886 184H959V92H701L719 48L607 22C585 84 546 143 497 187V181H220L225 171L183 164H258V139H320V164H440V139H530V59H440V29H320V59H258V29H140V59H48V139H140V157ZM765 184C755 208 742 228 725 247C704 228 687 207 672 184ZM375 250C371 315 365 343 359 353C354 359 349 361 342 361V271H159L177 250ZM194 332H250V358H194Z\"/>"},"k-rain":{"viewBox":"0 0 1000 1000","body":"<path d=\"M425 566V736C387 706 329 663 289 634L223 695V536C269 568 328 610 357 636ZM425 533C387 506 331 471 292 446L223 513V430H425ZM44 80V223H425V295H84V974H223V728C268 765 324 810 352 840L425 766V961H568V724C616 760 675 805 705 834L781 754V828C781 843 775 847 759 848C744 848 687 848 646 846C665 879 686 935 693 971C768 971 825 969 867 949C910 928 924 894 924 830V295H568V223H958V80ZM568 532C617 565 683 609 714 636L781 563V733C741 702 675 658 631 628L568 689ZM568 517V430H781V531C741 505 681 469 640 444Z\"/>"},"k-typhoon":{"viewBox":"0 0 1000 1000","body":"<path d=\"M135 273V458C135 583 125 758 14 877C42 895 100 950 120 978C250 841 275 611 275 460V387H724C725 747 737 974 883 974C962 974 986 912 995 779C968 756 935 715 910 680C909 764 904 830 894 830C860 830 862 609 867 273ZM286 550V773H432V835L246 843L256 959L640 933C645 948 648 963 650 975L763 940C754 894 727 827 700 773H708V550H553V508C610 503 664 497 710 488L644 396C551 413 403 421 276 421C288 447 300 487 303 513C344 514 388 514 432 513V550ZM588 792 603 827 553 829V773H653ZM393 638H445V684H393ZM540 638H595V684H540ZM423 25V126H245V45H98V245H907V45H753V126H573V25Z\"/>"},"k-tornado":{"viewBox":"0 0 1000 1000","body":"<path d=\"M235 202C245 221 254 245 260 267H45V387H955V267H741L773 202H906V86H574V25H420V86H104V202ZM608 202 584 267H398L412 264C409 247 400 223 390 202ZM720 661V706H572V661ZM720 567H572V528H720ZM425 661V706H289V661ZM425 567H289V528H425ZM141 421V849H289V812H425V821C425 942 468 978 621 978C654 978 776 978 810 978C929 978 969 944 984 830C950 823 903 808 871 790V421ZM856 812C849 858 835 868 796 868C765 868 663 868 637 868C582 868 572 862 572 820V812Z\"/>"},"k-wxinfo":{"viewBox":"0 0 1000 1000","body":"<path d=\"M132 656C181 683 234 715 286 749C219 804 139 850 54 882C86 908 139 965 161 995C248 954 331 899 406 832C461 873 509 913 541 948L657 837C621 801 569 762 510 722C546 678 578 630 605 579L469 535H662C669 784 702 977 856 977C941 977 967 919 977 794C947 772 912 735 884 701C883 780 879 831 866 832C818 832 806 645 810 414H185C213 384 240 349 264 311V381H845V265H291L307 235H933V116H359C367 95 374 74 380 52L227 19C191 158 115 287 14 360C50 380 113 422 143 449V535H462C442 574 418 611 390 646C337 614 283 584 236 560Z\"/>"},"k-marine":{"viewBox":"0 0 1000 1000","body":"<path d=\"M68 136C125 163 197 207 230 240L317 124C280 91 205 53 149 30ZM24 404C80 429 152 472 184 504L270 387C233 355 160 318 104 297ZM40 888 172 967C217 865 261 753 298 644L182 564C138 684 81 809 40 888ZM425 24C396 137 340 249 269 316C303 334 364 375 391 399L405 383L391 504H292V635H374C362 724 348 808 335 875L473 884L481 835H741L736 844C726 857 716 861 700 861C680 861 646 860 606 857C625 889 640 940 641 974C690 976 737 976 768 970C803 964 829 953 854 918C865 903 875 877 882 835H968V712H898L904 635H981V504H911L917 369C918 353 919 312 919 312H455L485 261H959V132H542C551 107 560 81 567 55ZM532 435H592L586 504H524ZM715 435H782L779 504H710ZM509 635H574L565 712H499ZM698 635H771L765 712H689Z\"/>"},"k-heat":{"viewBox":"0 0 1000 1000","body":"<path d=\"M281 250H697V273H281ZM281 145H697V167H281ZM351 373V398H127V498H351V525H53V630H289C200 657 105 679 10 695C32 722 67 778 81 808C124 799 166 788 209 777V974H351V956H713V974H861V659H545L606 630H945V525H782C833 488 879 449 920 405L844 360V56H141V362H789C763 388 735 412 704 435V398H497V373ZM497 525V498H606L556 525ZM351 845H713V869H351ZM351 766V747H713V766Z\"/>"},"k-wildfire":{"viewBox":"0 0 1000 1000","body":"<path d=\"M640 24V228H483V365H618C572 492 496 621 405 707C431 743 469 799 485 841C544 782 596 701 640 610V974H786V624C814 696 845 761 879 812C904 774 953 725 987 700C919 618 855 491 814 365H956V228H786V24ZM192 24V228H44V365H172C140 474 83 595 15 671C38 710 72 771 86 814C126 766 162 699 192 625V974H334V567C356 603 377 639 391 668L480 542C459 516 365 407 334 379V365H459V228H334V24Z\"/>"},"k-fire":{"viewBox":"0 0 1000 1000","body":"<path d=\"M163 222C150 337 118 432 49 494L183 575C267 501 294 383 311 254ZM769 220C741 310 689 423 643 497L770 552C819 484 878 380 931 281ZM494 39H415V347C415 516 312 741 29 849C61 878 113 941 132 974C342 882 463 703 494 598C526 699 660 883 872 974C894 932 940 869 974 837C682 726 574 519 574 346V39Z\"/>"},"k-crime":{"viewBox":"0 0 1000 1000","body":"<path d=\"M292 36C276 62 259 89 239 114C209 82 173 50 129 20L24 104C77 141 117 180 148 220C106 263 61 301 15 331C47 357 92 405 114 437C149 413 183 386 216 355C222 373 226 391 229 410C178 495 91 588 11 637C47 664 89 713 113 749C155 715 200 669 241 619C239 714 230 786 213 809C204 821 196 828 178 830C154 833 112 834 49 828C78 871 92 925 93 974C153 977 201 977 250 963C278 955 303 940 322 915C373 847 387 711 387 574C387 459 377 346 326 241C357 203 386 163 411 122ZM445 97V757C445 922 489 966 630 966C661 966 767 966 800 966C930 966 971 901 988 726C948 717 887 690 852 666C844 798 835 827 786 827C764 827 673 827 649 827C599 827 593 820 593 758V236H778V451C778 464 772 468 755 468C739 468 674 468 629 465C648 504 668 566 674 608C754 608 815 607 862 585C910 562 923 522 923 455V97Z\"/>"},"k-accident":{"viewBox":"0 0 1000 1000","body":"<path d=\"M65 476V931H199V878H446C468 910 491 950 500 973C582 934 650 887 706 829C755 888 816 937 890 975C911 936 956 877 989 849C911 815 849 766 799 704C856 604 893 483 917 337H975V200H687C700 151 711 99 720 47L572 24C557 127 532 226 494 310V203H339V25H193V203H25V338H193V476ZM772 337C760 422 741 497 713 562C683 494 661 418 645 337ZM480 338C458 383 431 422 401 453L433 476H339V338ZM551 513C571 583 595 647 625 705C582 753 530 793 465 825V501C488 519 509 538 521 551C531 539 541 526 551 513ZM199 611H327V743H199Z\"/>"},"k-conflict":{"viewBox":"0 0 1000 1000","body":"<path d=\"M302 26C252 119 162 221 27 296C61 317 110 365 133 398L187 360V407H420V455H28V586H420V637H149V768H420V821C420 836 414 840 395 841C377 841 310 841 260 838C280 876 304 937 311 977C393 977 458 974 506 953C555 932 569 896 569 824V768H718V805H866V586H974V455H866V281H659C693 244 726 206 750 173L646 101L622 107H425L457 56ZM569 407H718V455H569ZM569 586H718V637H569ZM280 281C297 265 313 248 328 231H524C510 248 495 265 481 281Z\"/>"},"k-manmade":{"viewBox":"0 0 1000 1000","body":"<path d=\"M398 45C391 176 413 619 15 850C66 884 113 929 139 967C332 841 436 665 493 497C553 672 665 858 878 966C900 926 943 877 990 842C619 666 571 255 563 111L566 45Z\"/>"},"k-epidemic":{"viewBox":"0 0 1000 1000","body":"<path d=\"M14 589 54 727 150 670C132 742 100 812 44 869C72 886 128 939 148 966C269 847 303 652 310 495C330 514 357 545 374 570H362V686H496L406 707C430 749 457 785 487 816C425 836 355 850 278 857C302 887 329 940 342 976C442 961 532 939 611 905C687 943 782 965 901 977C919 937 956 877 987 846C898 842 822 832 758 815C820 762 868 693 901 603L809 565L782 570H444C523 529 550 470 556 407H670V412C670 519 698 553 796 553C815 553 838 553 858 553C934 553 966 521 978 409C942 401 886 380 860 361C858 427 854 440 842 440C838 440 828 440 824 440C813 440 812 437 812 410V289H423V373C423 418 413 454 311 483L312 426V255H968V126H624V25H470V126H174V326C160 286 141 244 123 208L19 260C47 322 74 402 82 453L174 403V425C174 454 174 485 172 517C112 546 56 573 14 589ZM697 686C675 713 648 736 617 756C588 736 565 713 546 686Z\"/>"},"k-space":{"viewBox":"0 0 1000 1000","body":"<path d=\"M425 544V612H298V544ZM570 544H698V612H570ZM425 294V411H156V974H298V941H698V974H847V411H570V294ZM298 734H425V808H298ZM698 734V808H570V734ZM73 125V386H216V258H778V386H929V125H575V26H419V125Z\"/>"},"m-bell":{"viewBox":"9 11 82 70","body":"<g fill=\"currentColor\"><path d=\"M33.6 52.5C33.9 38.5 40 29.6 50 27.5C60 29.6 66.1 38.5 66.4 52.5Z\"/><path d=\"M33.4 56.5H66.6L69.2 69H30.8Z\"/><rect x=\"26.5\" y=\"71\" width=\"47\" height=\"7.5\" rx=\"3.75\"/></g><circle cx=\"50\" cy=\"20.5\" r=\"5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\"/><path d=\"M20.5 41.5Q13.5 53 20.5 64.5M79.5 41.5Q86.5 53 79.5 64.5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linecap=\"round\"/>"}};
const SITE_CORE_DIGEST = '18c461f8f9be1453';

export { Core, KIND, PREFN, SEVCOL, TXT, SPRITE, SITE_CORE_DIGEST };
