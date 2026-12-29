// 世界の警報の「対象地域の文」を、州・県（第1級の行政区画）に結び付ける。サイトが、分かった州・県だけを塗るために使う。
//
// 方針：確かに合うものだけを返す。1か所でも分からない地域があれば rest=true を返し、サイトは国全体の色を残す（見落としを防ぐ）。
// 名前の元：Natural Earth（公有、https://www.naturalearthdata.com/）。中国は、電文の番号の先頭2桁（国家標準 GB/T 2260 の省の番号）で決める。
// 下の ALIAS は、発表機関が使う呼び名（区・郡の名前、略称、つづりの違い）を、所属する州・県に当てた表。
import { readFileSync } from 'node:fs';
const DATA = JSON.parse(readFileSync(new URL('./adm1.json', import.meta.url), 'utf8'));

/* ---- つづりをそろえる ---- */
const SP = { ł: 'l', Ł: 'l', ø: 'o', Ø: 'o', đ: 'd', Đ: 'd', ı: 'i', ß: 'ss', æ: 'ae', Æ: 'ae', œ: 'oe', ð: 'd', þ: 'th', ə: 'a', '`': '', '’': '', "'": '', 'ʼ': '', 'ʻ': '' };
export const norm = s => String(s).replace(/&amp;/g, '&').replace(/[łŁøØđĐıßæÆœðþə`’'ʼʻ]/g, c => SP[c]).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const TYPE = [[/\b(oblast|oblysy|oblasy|oblasty|region|regione|regiao|viloyati|velayat|maakunta)\b/g, 'region'], [/\b(krai|kray)\b/g, 'krai'], [/\b(respublika|republic|republik)\b/g, 'republic'], [/\b(autonomous (okrug|district|area)|avtonomnyy okrug)\b/g, 'okrug'], [/\b(province|provincia|provincie|provinsi|provinz|voivodeship|wojewodztwo|vilayeti|ostan)\b/g, 'province'], [/\b(county|megye|judet|judetul|maakond|zupanija|apskritis|fylke|lan)\b/g, 'county'], [/\b(governorate|muhafazat|mintaqat)\b/g, 'governorate'], [/\b(department|departamento|departement)\b/g, 'department'], [/\b(state|estado|edo)\b/g, 'state'], [/\b(kraj|canton|kanton|prefecture|parish|division|emirate|wilaya)\b/g, 'unit']];
const TW = /\b(region|krai|republic|okrug|province|county|governorate|department|state|unit|district)\b/g;
/** 種類の言葉（州・県など）のつづりをそろえ、最後に回す */
export function canon(s) { let t = norm(s), ty = ''; for (const [re, k] of TYPE) t = t.replace(re, k); const m = t.match(/\b(region|krai|republic|okrug|province|county|governorate|department|state|unit)\b/); if (m) { ty = m[1]; t = t.replace(m[0], ' '); } t = t.replace(/^\s*(the|de|del|da|do|of|la region|autonomous)\s+/, ' ').replace(/\s+/g, ' ').trim().replace(/^(of|de|del|da|do) /, ''); return [t, ty]; }

const A = (o) => { const r = {}; for (const k in o) for (const n of o[k].split(',')) r[norm(n)] = k; return r; };
const ALIAS = {
  // 旧ソ連の国々：2022年にできた州（ジェティス・アバイ・ウルタウ）は、境界のデータでは分かれる前の州に入る
  KZ: A({ 'KZ-_3207': 'Jetısu,Jetisu,Zhetysu,Almaty Region', 'KZ-VOS': 'Abai', 'KZ-KAR': 'Ulytau,Ulıtau,Karaganda', 'KZ-YUZ': 'Turkistan,Turkestan', 'KZ-AKM': 'Akmola', 'KZ-AKT': 'Aktobe', 'KZ-KZY': 'Kyzylorda', 'KZ-KUS': 'Kostanay', 'KZ-MAN': 'Mangystau,Mangistau' }),
  KG: A({ 'KG-Y': 'Ak-Suu,Issyk Kul,Issyk-Kul,Ysyk-Kol,Jeti-Oguz,Tong,Tup,Balykchy,Karakol', 'KG-N': 'Ak-Talaa,At-Bashi,Jumgal,Kochkor,Naryn', 'KG-C': 'Alamudun,Chuy,Chui,Jayyl,Kemin,Moskva,Panfilov,Sokuluk,Ysyk-Ata,Tokmok', 'KG-T': 'Bakay-Ata,Kara-Buura,Manas,Talas', 'KG-J': 'Aksy,Ala-Buka,Bazar-Korgon,Chatkal,Nooken,Suzak,Toguz-Toro,Toktogul,Jalal-Abad', 'KG-O': 'Alay,Aravan,Chong-Alay,Kara-Kulja,Kara-Suu,Nookat,Uzgen,Osh', 'KG-B': 'Batken,Kadamjay,Leilek' }),
  RU: A({ 'RU-KDA': 'Sochi', 'RU-KYA': 'Taymyrskiy Dolgano-Nenetskiy m.r.,Taymyr', 'RU-ARK': 'Novay Zemly,Novaya Zemlya', 'RU-YAN': 'Yamalo-Nenets', 'RU-SA': 'Sakha', 'RU-MOW': 'Moscow Region,Moscow Oblast', 'RU-MOS': 'Moscow', 'RU-ALT': 'Altai Krai,Altay Krai', 'RU-AL': 'Altai Republic,Republic of Altai', 'RU-KB': 'Kabardino-Balkar Republic,Kabardino-Balkaria', 'RU-ORL': 'Oryol', 'RU-SAK': 'Sakhalin' }),
  UZ: A({ 'UZ-SU': 'Surkhandarya', 'UZ-QA': 'Kashkadarya', 'UZ-SI': 'Syrdarya', 'UZ-JI': 'Jizzakh', 'UZ-FA': 'Fergana', 'UZ-XO': 'Khorezm', 'UZ-NW': 'Navoi', 'UZ-TO': 'Tashkent Region,Tashkent Region (foothill and mountainous regions)', 'UZ-TK': 'Tashkent,Tashkent city', 'UZ-AN': 'Andijan' }),
  SK: A({ 'SK-BL': 'Bratislava,Malacky,Pezinok,Senec', 'SK-TA': 'Dunajská Streda,Galanta,Hlohovec,Piešťany,Senica,Skalica,Trnava', 'SK-TC': 'Bánovce nad Bebravou,Ilava,Myjava,Nové Mesto nad Váhom,Partizánske,Považská Bystrica,Prievidza,Púchov,Trenčín', 'SK-NI': 'Komárno,Levice,Nitra,Nové Zámky,Šaľa,Topoľčany,Zlaté Moravce', 'SK-ZI': 'Bytča,Čadca,Dolný Kubín,Kysucké Nové Mesto,Liptovský Mikuláš,Martin,Námestovo,Ružomberok,Turčianske Teplice,Tvrdošín,Žilina', 'SK-BC': 'Banská Bystrica,Banská Štiavnica,Brezno,Detva,Krupina,Lučenec,Poltár,Revúca,Rimavská Sobota,Veľký Krtíš,Zvolen,Žarnovica,Žiar nad Hronom', 'SK-PV': 'Bardejov,Humenné,Kežmarok,Levoča,Medzilaborce,Poprad,Prešov,Sabinov,Snina,Stará Ľubovňa,Stropkov,Svidník,Vranov nad Topľou', 'SK-KI': 'Gelnica,Košice,Košice okolie,Michalovce,Rožňava,Sobrance,Spišská Nová Ves,Trebišov' }),
  FI: A({ 'FI-14': 'Pudasjärvi,Kuusamo,Taivalkoski,North Ostrobothnia,Pohjois-Pohjanmaa', 'FI-10': 'Keminmaa,Rovaniemi,Posio,Utsjoki,Enontekiö,Inari,Lappi,Kemijärvi,Salla,Sodankylä,Kittilä,Muonio,Pelkosenniemi,Savukoski,Tornio,Ylitornio,Pello,Kolari,Ranua,Simo,Tervola,Kemi', 'FI-03': 'South Ostrobothnia,Etelä-Pohjanmaa', 'FI-15': 'Pohjois-Savo,North Savo', 'FI-04': 'Etelä-Savo,South Savo', 'FI-19': 'Varsinais-Suomi,Southwest Finland', 'FI-06': 'Kanta-Häme', 'FI-07': 'Keski-Pohjanmaa', 'FI-08': 'Keski-Suomi' }),
  SA: A({ 'SA-04': 'Eastern', 'SA-08': 'Northern Borders', 'SA-12': 'Jowf,Jawf,Al Jowf', 'SA-09': 'Jazan', 'SA-03': 'Madinah,Medina', 'SA-02': 'Makkah,Mecca', 'SA-01': 'Riyadh', 'SA-05': 'Qassim,Qasim', 'SA-06': 'Hail', 'SA-11': 'Bahah,Baha', 'SA-14': 'Asir' }),
  ID: A({ 'ID-YO': 'DI Yogyakarta', 'ID-JK': 'DKI Jakarta,Jakarta', 'ID-KR': 'Kep. Riau', 'ID-BB': 'Kep. Bangka Belitung', 'ID-PA': 'Papua Pegunungan,Papua Selatan,Papua Tengah', 'ID-PB': 'Papua Barat Daya', 'ID-KI': 'Kalimantan Utara' }),
  ES: A({ 'ES-L': 'Valle de Arán', 'ES-NA': 'Pirineo navarro', 'ES-HU': 'Pirineo oscense,Sur de Huesca', 'ES-CC': 'Meseta cacereña,Tajo y Alagón,Norte de Cáceres', 'ES-O': 'Suroccidental asturiana,Cordillera y Picos de Europa,Litoral oriental asturiano,Litoral occidental asturiano,Central y Valles Mineros,Litoral de Asturias', 'ES-S': 'Litoral cántabro', 'ES-PM': 'Menorca,Mallorca,Ibiza y Formentera,Ibiza,Sierra Tramontana', 'ES-BI': 'Bizkaia litoral', 'ES-SS': 'Gipuzkoa litoral', 'ES-PO': 'Rias Baixas', 'ES-LU': 'A Mariña', 'ES-GI': 'Ampurdán', 'ES-ZA': 'Sanabria', 'ES-BA': 'Vegas del Guadiana' }),
  CL: A({ 'CL-RM': 'Metopolitana,Metropolitana', 'CL-VS': 'Isla de Pascua', 'CL-AI': 'Aysén,Aisén', 'CL-LI': "O'Higgins", 'CL-MA': 'Magallanes', 'CL-BI': 'Biobío' }),
  MX: A({ 'MX-AGU': 'AGS', 'MX-BCN': 'BC', 'MX-CAM': 'CAMP', 'MX-COA': 'COAH', 'MX-CHP': 'CHIS', 'MX-CHH': 'CHIH', 'MX-DIF': 'CDMX,Ciudad de México', 'MX-DUR': 'DGO', 'MX-GUA': 'GTO', 'MX-HID': 'HGO', 'MX-MEX': 'MEX,Edomex', 'MX-MIC': 'MICH', 'MX-NLE': 'NL', 'MX-QUE': 'QRO', 'MX-ROO': 'QROO', 'MX-TAM': 'TAMPS', 'MX-TLA': 'TLAX', 'MX-BCS': 'BCS', 'MX-COL': 'COL', 'MX-GRO': 'GRO', 'MX-JAL': 'JAL', 'MX-MOR': 'MOR', 'MX-NAY': 'NAY', 'MX-OAX': 'OAX', 'MX-PUE': 'PUE', 'MX-SLP': 'SLP', 'MX-SIN': 'SIN', 'MX-SON': 'SON', 'MX-TAB': 'TAB', 'MX-VER': 'VER', 'MX-YUC': 'YUC', 'MX-ZAC': 'ZAC' }),
  BY: A({ 'BY-MI': 'Minsk Region,Minsk Oblast', 'BY-HM': 'Minsk,Minsk city' }),
  UA: A({ 'UA-32': 'Kyiv oblast,Kyiv region,Kiev oblast', 'UA-30': 'Kyiv,Kyiv city', 'UA-43': 'Autonomous Republic of Crimea' }),
  IE: A({ 'IE-_78': 'Cork', 'IE-_1444': 'Waterford', 'IE-_726': 'Limerick', 'IE-_713': 'Galway' }),
  AR: A({ 'AR-B': 'Buenos Aires', 'AR-C': 'CABA,Ciudad Autónoma de Buenos Aires,Capital Federal' }),
  AT: A({ 'AT-1': 'Eisenstadt,Rust,Eisenstadt-Umgebung,Güssing,Jennersdorf,Mattersburg,Neusiedl am See,Oberpullendorf,Oberwart', 'AT-2': 'Klagenfurt,Klagenfurt am Wörthersee,Klagenfurt Land,Villach,Villach Land,Feldkirchen,Hermagor,Sankt Veit an der Glan,Spittal an der Drau,Völkermarkt,Wolfsberg', 'AT-3': 'Krems,Krems an der Donau,Krems Land,Sankt Pölten,Sankt Pölten Land,Waidhofen an der Ybbs,Wiener Neustadt,Wiener Neustadt Land,Amstetten,Baden,Bruck an der Leitha,Gänserndorf,Gmünd,Hollabrunn,Horn,Korneuburg,Lilienfeld,Melk,Mistelbach,Mödling,Neunkirchen,Scheibbs,Tulln,Waidhofen an der Thaya,Zwettl', 'AT-4': 'Linz,Linz-Land,Steyr,Steyr-Land,Wels,Wels-Land,Braunau am Inn,Eferding,Freistadt,Gmunden,Grieskirchen,Kirchdorf an der Krems,Perg,Ried im Innkreis,Rohrbach,Schärding,Urfahr-Umgebung,Vöcklabruck', 'AT-5': 'Salzburg-Umgebung,Hallein,Sankt Johann im Pongau,Tamsweg,Zell am See', 'AT-6': 'Graz,Graz-Umgebung,Bruck-Mürzzuschlag,Deutschlandsberg,Hartberg-Fürstenfeld,Leibnitz,Leoben,Liezen,Murau,Murtal,Südoststeiermark,Voitsberg,Weiz', 'AT-7': 'Innsbruck,Innsbruck-Land,Imst,Kitzbühel,Kufstein,Landeck,Lienz,Reutte,Schwaz', 'AT-8': 'Bludenz,Bregenz,Dornbirn,Feldkirch' }),
  GR: A({ 'GR-L': 'Dodekanisa Islands,Dodekanisa,Kyklades', 'GR-K': 'North East Aegean Islands', 'GR-J': 'East Peloponnisos', 'GR-H': 'East Sterea & Evvoia' }),
  NZ: A({ 'NZ-WTC': 'Buller,Grey,Westland', 'NZ-WGN': 'Wairarapa', 'NZ-HKB': 'Hawkes Bay' }),
  LK: A({ 'LK-11': 'Colombo', 'LK-31': 'Galle', 'LK-13': 'Kalutara', 'LK-32': 'Matara', 'LK-91': 'Rathnapura', 'LK-23': 'Nuwara Eliya', 'LK-92': 'Kegalle', 'LK-21': 'Kandy', 'LK-61': 'Kurunegala', 'LK-62': 'Puttalam', 'LK-53': 'Trincomalee', 'LK-51': 'Batticaloa', 'LK-41': 'Jaffna', 'LK-45': 'Mullaitivu', 'LK-43': 'Mannar', 'LK-44': 'Vavuniya', 'LK-72': 'Polonnaruwa', 'LK-82': 'Monaragala', 'LK-42': 'Kilinochchi' })
};
// いくつかの州・県をまとめた呼び名（統計上の地方など）
const GROUP = {
  HU: { 'central hungary': 'BU PE', 'central transdanubia': 'FE KE VE', 'western transdanubia': 'GS VA ZA', 'southern transdanubia': 'BA SO TO', 'northern hungary': 'BZ HE NO', 'northern great plain': 'HB JN SZ', 'southern great plain': 'BK BE CS' },
  HR: { 'brodsko posavska': '_1602', 'pozesko slavonska': '_1604', 'west istrian coast region': '18', 'kvarner i kvarneric region': '08', 'velebit channel region': '09 13', 'north dalmatia region': '13 15', 'middle dalmatia region': '17', 'south dalmatia region': '19' },
  IE: { dublin: '_5573 _5574 _5575 _5576', tipperary: '_724 _5572' },
  PL: { 'eastern coastal zone': 'PM', 'western coastal zone': 'ZP', 'central coastal zone': 'PM ZP' },
  IT: { 'emilia e romagna': '@emilia romagna', 'puglia': '@apulia', 'sicilia': '@sicily', 'valle d aosta': '@valle daosta', 'trentino alto adige': '@trentino alto adige' }
};
// 名前が文の途中に入る国（「Montaña de Lugo」「Northern Västerbotten Mountains」）
const INSIDE = new Set(['ES', 'SE', 'CL']);
const GB = { 11: 'BJ', 12: 'TJ', 13: 'HE', 14: 'SX', 15: 'NM', 21: 'LN', 22: 'JL', 23: 'HL', 31: 'SH', 32: 'JS', 33: 'ZJ', 34: 'AH', 35: 'FJ', 36: 'JX', 37: 'SD', 41: 'HA', 42: 'HB', 43: 'HN', 44: 'GD', 45: 'GX', 46: 'HI', 50: 'CQ', 51: 'SC', 52: 'GZ', 53: 'YN', 54: 'XZ', 61: 'SN', 62: 'GS', 63: 'QH', 64: 'NX', 65: 'XJ' };

const idx = new Map();
function table(cc) {   // 国ごとの引き表：full＝種類の言葉つき、base＝種類の言葉なし（2つ以上に当たる名前は使わない）
  if (idx.has(cc)) return idx.get(cc); const d = DATA[cc]; if (!d) { idx.set(cc, null); return null; }
  const full = new Map(), base = new Map(), prim = new Map(), put = (m, k, c) => { if (!k) return; const s = m.get(k) || new Set(); s.add(c); m.set(k, s); };
  for (const c in d.n) { const code = cc + '-' + c; if (d.n[c].length) put(prim, canon(d.n[c][0])[0], code); for (const n of d.n[c]) { const [b, ty] = canon(n); put(full, b + '|' + ty, code); put(base, b, code); if (!ty && d.t[c]) put(full, b + '|' + canon(d.t[c])[1], code); } }
  const al = ALIAS[cc] || {}, gr = { ...(d.r || {}) }; for (const g in GROUP[cc] || {}) { const v = GROUP[cc][g]; const w = v[0] === '@' ? gr[v.slice(1)] : v.split(' ').map(x => cc + '-' + x); if (w) gr[g] = w; }
  const t = { full, base, prim, al, gr, words: [...base].filter(([k, s]) => s.size === 1 && k.length > 3 && !/^(centre|central|north|south|east|west)$/.test(k)).map(([k, s]) => [k, [...s][0]]).sort((a, b) => b[0].length - a[0].length) };
  idx.set(cc, t); return t;
}
const DIR = '(?:north|south|east|west|centre|center|middle|northern|southern|eastern|western|central|northeast|northwest|southeast|southwest|north eastern|north western|south eastern|south western)';
const LEAD = new RegExp('^(?:the )?(?:(?:large )?parts? of |most of |' + DIR + '(?:(?: and| &)? ' + DIR + ')* (?:parts? )?of |(?:arctic |northern |southern )?coasts? of |mountains? (?:areas? |regions? )?of )+(?:the )?');
/** ひとつの呼び名 → 州・県のコードの並び。分からなければ null */
function look(t, s) {
  const n = norm(s); if (!n) return null; if (t.al[n]) return [t.al[n]]; if (t.gr[n]) return t.gr[n];
  const [b, ty] = canon(s); if (!b) return null;
  const f = t.full.get(b + '|' + ty); if (f && f.size === 1) return [...f];
  if (/ district$/.test(n) && t.al[n.replace(/ district$/, '')]) return [t.al[n.replace(/ district$/, '')]];   // 「〇〇 district」は、表にあるものだけ（同じ名前の州と取り違えない）
  if (t.al[b]) return [t.al[b]]; if (t.gr[b]) return t.gr[b];
  const q = t.prim.get(b); if (q && q.size <= 4) return [...q];   // 正式な名前が合うもの。県と市が同じ名前なら両方
  const g = t.base.get(b); return g && g.size === 1 ? [...g] : null;
}
const flat = s => s.replace(/\([^()]*\)/g, ' ').replace(/\([^()]*$/, ' ');
function one(t, cc, seg) {   // 1つの区切り → { c: コード, rest: 分からない部分が残ったか }
  seg = seg.replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().replace(/[.,]+$/, ''); if (!seg) return { c: [], rest: false };
  const go = s => look(t, s) || look(t, norm(s).replace(LEAD, '')); let r = go(seg); if (r) return { c: r, rest: false };
  const out = flat(seg).trim(), inn = [...seg.matchAll(/\(([^()]*)\)/g)].map(m => m[1]);
  if (out && out !== seg && (r = go(out))) return { c: r, rest: false };
  for (const x of inn) if ((r = look(t, x)) && canon(x)[1]) return { c: r, rest: false };   // 「〇〇 district (Almaty Region)」：かっこの中が州の名前
  if (/ - /.test(seg) && (r = go(seg.split(' - ')[0]))) return { c: r, rest: false };       // 「Jowf region - Al Qurayyat」
  const m = out.match(/^(.+? (?:province|voivodeship|kraj|región|region))\b/i); if (m && (r = go(m[1]))) return { c: r, rest: false };
  const parts = (out || seg).split(/\s*(?:,|،|;| and | AND | & | y | e )\s*/).filter(Boolean);
  if (parts.length > 1) { const c = []; let rest = false; for (const p of parts) { const q = go(p); if (q) c.push(...q); else rest = true; } if (c.length) return { c, rest }; }
  const ws = seg.split(' '); if (ws.length > 1 && !/[^\p{L} ]/u.test(seg)) { const q = ws.map(w => look(t, w)); if (q.every(Boolean)) return { c: q.flat(), rest: false }; }
  if (INSIDE.has(cc)) { const n = ' ' + norm(seg) + ' '; for (const k in t.al) if (k.length > 5 && n.includes(' ' + k + ' ')) return { c: [t.al[k]], rest: false }; const c = []; let v = n; for (const [k, code] of t.words) if (v.includes(' ' + k + ' ')) { c.push(code); v = v.replace(' ' + k + ' ', ' | '); } if (c.length) return { c, rest: false }; }
  return { c: [], rest: true };
}
/** 国コード・対象地域の文・電文の番号 → { c: 州・県のコード（重なりなし）, rest: 分からない地域が残ったか } */
export function resolve(cc, area, id = '') {
  if (cc === 'CN') { const m = /^(\d{2})\d{3}/.exec(id), p = m && GB[m[1]]; return p ? { c: ['CN-' + p], rest: false } : { c: [], rest: true }; }
  const t = table(cc), s = String(area || '').replace(/&amp;/g, '&').trim(); if (!t || !s) return { c: [], rest: true };
  let segs = null;
  if (/[\p{L})]\s*:/u.test(s)) {   // 「Araucanía: Precordillera; Los Ríos: Litoral」「BUENOS AIRES: ... . SANTA FE: ...」：見出しだけを見る
    const heads = [...s.matchAll(/(?:^|[.;|\n]|\s\/\s)\s*([^:;.|\n]+?)\s*:/g)].map(m => m[1]);
    if (/^(districts?|provinces?|regions?|counties|states?|areas?)$/i.test(heads[0] || '')) segs = [s.slice(s.indexOf(':') + 1)]; else if (heads.length) { segs = heads; const left = s.split(/[;|\n]/).filter(x => x.trim() && !x.includes(':')); segs.push(...left); }
  }
  if (!segs) segs = s.split(/[;|\n]|\s\/\s/);
  const c = new Set(); let rest = false; for (const x of segs) { const r = one(t, cc, x); r.c.forEach(k => c.add(k)); if (r.rest) rest = true; }
  return { c: [...c], rest: rest || !c.size };
}
