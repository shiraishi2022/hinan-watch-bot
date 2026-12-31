// ブラジルと南アフリカの公式の警報を、各機関の配信から直接読む。世界気象機関（WMO）のまとめ（src/world.mjs）に、この2か国の警報が入っていないため（2026-12-31 に確認）。
// src/world.mjs から約10分に1回呼ばれ、同じ形（国×現象）にまとめて返す。電文は1通につき1度だけ読み、使う欄だけを data/direct.json に控える（相手の負担を減らすため）。
//
// 使ってよい根拠（2026-12-31 に確認）：どちらの配信にも copyright 欄に「public domain」とある。INMET はさらに「出典を示せば複製してよい」と書いている。発表した機関の名前を必ず示す。
//   ブラジル：国立気象研究所（INMET） https://apiprevmet3.inmet.gov.br/avisos/rss
//   南アフリカ：気象局（SAWS） https://caps.weathersa.co.za/Home/RssFeed
//
// 配信のくせ
//   INMET：一覧は、取り消し・差し替えの済んだものを自分で外す。ただし、取り消しの電文そのものも「Alert」として並ぶので、電文を読んで見分ける。更新・取り消しの電文の時刻の欄には、もとの警報の日付しかない。
//   SAWS：番号の前半が同じものは、同じ警報の続き（新しいものが前のものと入れ替わる）。発表元の略号は担当の事務所で、州ではない（GP はハウテン・リンポポ・ムプマランガの3州）。電文が消えていて読めないことがある。
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';

export const INMET = 'https://apiprevmet3.inmet.gov.br/avisos/rss', SAWS = 'https://caps.weathersa.co.za/Home/RssFeed';
const UA = 'hinan-watch-bot (+https://saigai.hinan.org/)', MIN = 60000, HOUR = 3600000, DAY = 86400000;
export const HOLD = 60 * MIN;   // これより長く配信を読めないときは、「警報なし」と取り違えないよう、その国を対応なしに戻す
export const COVER = { BR: ['Instituto Nacional de Meteorologia - INMET', -14.2, -51.9], ZA: ['South African Weather Service', -30.6, 22.9] };
const SEV = { Extreme: 4, Severe: 3, Moderate: 2, Minor: 1 }, T = s => Date.parse(s) || 0;

/* ---- 電文（CAP）から、使う欄だけを取り出す。多角形と注意の文は残さない ---- */
const un = s => s == null ? s : s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const all = (x, k) => [...x.matchAll(new RegExp('<(?:\\w+:)?' + k + '(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?' + k + '>', 'g'))].map(m => m[1]), one = (x, k) => un(all(x, k)[0]);
export function trim(xml) {
  if (!/<(?:\w+:)?alert[\s>]/.test(xml)) throw new Error('電文の形ではありません');
  const head = xml.split(/<(?:\w+:)?info>/)[0], o = {}; for (const k of ['identifier', 'sent', 'status', 'msgType', 'references']) { const v = one(head, k); if (v) o[k] = v; }
  o.info = all(xml, 'info').map(i => { const v = {}, st = all(i, 'parameter').find(p => one(p, 'valueName') === 'Estados'); for (const k of ['event', 'severity', 'expires']) v[k] = one(i, k); if (st) v.st = one(st, 'value'); v.area = [...new Set(all(i, 'area').map(a => one(a, 'areaDesc')).filter(Boolean))]; return v; });
  if (!o.identifier || !o.info.length) throw new Error('電文の形が変わりました'); return o;
}

/* ---- 州 ---- */
const UF = Object.fromEntries('AC:Acre,AL:Alagoas,AP:Amapá,AM:Amazonas,BA:Bahia,CE:Ceará,DF:Distrito Federal,ES:Espírito Santo,GO:Goiás,MA:Maranhão,MT:Mato Grosso,MS:Mato Grosso do Sul,MG:Minas Gerais,PA:Pará,PB:Paraíba,PR:Paraná,PE:Pernambuco,PI:Piauí,RJ:Rio de Janeiro,RN:Rio Grande do Norte,RS:Rio Grande do Sul,RO:Rondônia,RR:Roraima,SC:Santa Catarina,SP:São Paulo,SE:Sergipe,TO:Tocantins'.split(',').map(x => { const [c, n] = x.split(':'); return [n, 'BR-' + c]; }));
/** 「Amapá, Pará」→ 州の番号。1つでも分からなければ rest */
export function brStates(s) { const l = String(s || '').split(',').map(x => x.trim()).filter(Boolean), c = l.map(n => UF[n]).filter(Boolean); return { c, rest: !l.length || c.length < l.length }; }
// 南アフリカ：電文の地域は「市町村 / 町」。市町村の名前から州を決める。KZN と EC の事務所は1州だけを受け持つ
const names = s => new Set(s.split(','));
const ZA = {
  GP: { GT: names('City of Johannesburg,City of Tshwane,Ekurhuleni,Emfuleni,Lesedi,Merafong City,Midvaal,Mogale City,Rand West City'), MP: names('Albert Luthuli,Chief Albert Luthuli,Bushbuckridge,City of Mbombela,Dipaleseng,Dr JS Moroka,Emakhazeni,Emalahleni,Govan Mbeki,Lekwa,Mbombela,Msukaligwa,Nkomazi,Pixley Ka Seme,Steve Tshwete,Thaba Chweu,Thembisile Hani,Victor Khanye,eMkhondo,Mkhondo'), LP: names('Ba-Phalaborwa,Bela-Bela,Blouberg,Collins Chabane,Elias Motsoaledi,Ephraim Mogale,Fetakgomo/Greater Tubatse,Greater Giyani,Greater Letaba,Greater Tzaneen,Lepele-Nkumpi,Lephalale,Makhado,Makhuduthamaga,Maruleng,Modimolle/Mookgopong,Mogalakwena,Molemole,Musina,Polokwane,Thabazimbi,Thulamela') },
  FS: { FS: names('Dihlabeng,Kopanong,Letsemeng,Mafube,Maluti a Phofung,Mangaung,Mantsopa,Masilonyana,Matjhabeng,Metsimaholo,Mohokare,Moqhaka,Nala,Ngwathe,Nketoana,Phumelela,Setsoto,Tokologo,Tswelopele'), NW: names('City of Matlosana,Ditsobotla,Greater Taung,JB Marks,Kagisano/Molopo,Kgetlengrivier,Lekwa-Teemane,Local Municipality of Madibeng,Madibeng,Mahikeng,Mamusa,Maquassi Hills,Moretele,Moses Kotane,Naledi,Ramotshere Moiloa,Ratlou,Rustenburg,Tswaing'), NC: names('!Kheis,Dawid Kruiper,Dikgatlong,Emthanjeni,Ga-Segonyana,Gamagara,Joe Morolong,Kai !Garib,Kareeberg,Kgatelopele,Magareng,Phokwane,Renosterberg,Siyancuma,Siyathemba,Sol Plaatjie,Sol Plaatje,Thembelihle,Tsantsabane,Ubuntu,Umsobomvu') },
  WC: { NC: names('Hantam,Kamiesberg,Karoo Hoogland,Khâi-Ma,Nama Khoi,Richtersveld'), WC: names('Beaufort West,Bergrivier,Bitou,Breede Valley,Cape Agulhas,Cederberg,City of Cape Town,City of Cape town,Drakenstein,George,Hessequa,Kannaland,Knysna,Laingsburg,Langeberg,Matzikama,Mossel Bay,Oudtshoorn,Overstrand,Prince Albert,Saldanha Bay,Stellenbosch,Swartland,Swellendam,Table Bay,Theewaterskloof,Witzenberg') }
}, ONLY = { KZN: 'NL', EC: 'EC' };
export function zaState(area, office) { if (ONLY[office]) return 'ZA-' + ONLY[office]; const n = String(area).split(' / ')[0].split(' - ')[0].replace(/^M_/, '').trim(); for (const [p, s] of Object.entries(ZA[office] || {})) if (s.has(n)) return 'ZA-' + p; return null; }
const zaName = a => String(a).replace(/^M_/, '').replace(/^(.+?) \/ \1$/, '$1');

/* ---- 控えから、いま出ているものを選ぶ ---- */
/** ブラジル：一覧に残っていて（一覧より古い番号は、取り消しの参照がなくて）、取り消しでなく、期限の前のもの */
export function activeBr(st, now) {
  const L = Object.entries(st.msg || {}).map(([i, m]) => ({ i: +i, ...m })), gone = new Set(L.filter(m => /^(Update|Cancel)$/.test(m.msgType)).flatMap(m => String(m.references || '').split(' ').map(x => x.split(',')[1])).filter(Boolean)), out = [];
  for (const m of L) { if (m.status !== 'Actual' || m.msgType === 'Cancel' || gone.has(m.identifier)) continue;
    for (const i of m.info) { const e = T(i.expires); if (!e || e <= now) continue; const q = brStates(i.st); out.push({ c: 'BR', ev: i.event, s: SEV[i.severity] || 1, as: i.area.flatMap(a => a.replace(/^Aviso para as [áÁ]reas:\s*/i, '').split(/,\s*/)), cs: q.c, rest: q.rest, t: m.at, e }); } }
  return out;
}
const series = id => String(id).replace(/20\d\d(\.\d\d){5}$/, '');
/** 南アフリカ：同じ警報の続きは、いちばん新しいものだけ。電文を読めなかったものは、種類と時刻だけを「内容は未確認」として、発表から24時間まで出す */
export function activeZa(st, now) {
  const L = Object.entries(st.msg || {}).map(([i, m]) => ({ i, office: i.split('_')[0].toUpperCase(), ...m })), top = new Map(), out = []; for (const m of L) if (m.identifier) { const k = series(m.identifier); if (!top.has(k) || top.get(k).at < m.at) top.set(k, m); }
  for (const m of top.values()) { if (m.status !== 'Actual' || m.msgType === 'Cancel') continue; for (const i of m.info) { const e = T(i.expires); if (!e || e <= now) continue; const cs = new Set(); let rest = false; for (const a of i.area) { const p = zaState(a, m.office); p ? cs.add(p) : rest = true; } out.push({ c: 'ZA', ev: i.event, s: SEV[i.severity] || 1, as: i.area.map(zaName), cs: [...cs], rest: rest || !cs.size, t: m.at, e }); } }
  for (const m of L) { if (m.identifier || now - m.at > DAY || [...top.values()].some(q => q.at > m.at && q.office === m.office && q.info.some(i => i.event === m.title))) continue; const p = ONLY[m.office]; out.push({ c: 'ZA', ev: m.title + ' (details not available)', s: 1, as: [], cs: p ? ['ZA-' + p] : [], rest: !p, t: m.at, e: 0 }); }
  return out;
}
// 現象の見分けのうち、世界の分（src/world.mjs の hazard）で拾えない言い方
const MORE = [[/vendaval|ventos? costeiros?/i, 'wind'], [/geada|decl[ií]nio de temp|onda de frio|friagem/i, 'cold'], [/ressaca|mar grosso|hazardous seas|damaging waves/i, 'wave'], [/\bneve\b/i, 'snow'], [/veld ?fire/i, 'fire']];
/** 国×現象にまとめる（形は src/world.mjs の build と同じ） */
export function group(l, now, hazard, src) {
  const g = new Map();
  for (const x of l) { const m = MORE.find(([re]) => re.test(x.ev)), h = m ? m[1] : hazard(x.ev, ''), k = x.c + ':' + h, o = g.get(k) || { id: k, c: x.c, h, s: 0, n: 0, ev: [], a: [], t: 0, e: 0, src, r: {}, u: 0 }; g.set(k, o);
    for (const c of x.cs) o.r[c] = Math.max(o.r[c] || 0, x.s); if (x.rest) o.u = Math.max(o.u, x.s);
    o.n++; o.t = Math.max(o.t, Math.min(x.t, now)); o.e = Math.max(o.e, x.e); if (x.s > o.s) { o.s = x.s; o.a = []; o.ev = []; }
    if (x.s === o.s) { if (o.ev.length < 3 && !o.ev.includes(x.ev)) o.ev.push(x.ev.slice(0, 90)); for (const a of x.as) if (a && !o.a.includes(a.slice(0, 70))) o.a.push(a.slice(0, 70)); } }
  return [...g.values()].map(o => ({ ...o, a: o.a.slice(0, 6).join(' / ') + (o.a.length > 6 ? ' … (+' + (o.a.length - 6) + ')' : '') }));
}

/* ---- 読む ---- */
const pool = async (l, k, f) => { let i = 0; await Promise.all(Array.from({ length: k }, async () => { while (i < l.length) await f(l[i++]); })); };
const items = (xml, name) => { if (!/<rss[\s>]/.test(xml)) throw new Error(name + '：配信の形が変わりました'); return all(xml, 'item'); };
async function readBr(st, get, now, log) {
  const L = items(await get(INMET), 'INMET').map(x => ({ i: +(/rss\/(\d+)/.exec(one(x, 'link') || '') || [])[1], end: T(((/Fim<\/th><td>([\d-]+ [\d:]+)/.exec(x) || [])[1] || '').replace(' ', 'T') + '-03:00') })).filter(x => x.i); if (!L.length) throw new Error('INMET：一覧が空です');
  const on = new Set(L.map(x => x.i)), min = Math.min(...on), msg = {}; for (const [i, m] of Object.entries(st.msg || {})) if ((+i < min || on.has(+i)) && Math.max(...m.info.map(q => T(q.expires))) > now) msg[i] = m;
  const want = L.filter(x => !msg[x.i] && (!x.end || x.end > now)).sort((a, b) => a.i - b.i).slice(0, 90); let bad = 0;
  await pool(want, 4, async x => { try { msg[x.i] = trim(await get(INMET + '/' + x.i)); } catch (e) { bad++; } });
  // 時刻：新しい警報は電文の時刻。更新は電文に時刻がないので、それより前の番号の警報の時刻（はじめて読むとき）か、いま（前から読んでいるとき）にする
  let last = 0; for (const i of Object.keys(msg).map(Number).sort((a, b) => a - b)) { const m = msg[i]; if (m.msgType === 'Alert') m.at = T(m.sent); else if (!m.at) m.at = st.at && now - st.at < HOLD ? now : last || T(m.sent); last = Math.max(last, m.at); }
  if (bad) log('ブラジル：読めない電文 ' + bad + '通'); if (want.length && bad === want.length && want.length > 2) throw new Error('INMET：電文を読めません'); return msg;
}
async function readZa(st, get, now, log) {
  const L = [...new Map(items(await get(SAWS), 'SAWS').map(x => { const u = one(x, 'link') || '', i = u.split('/').pop(); return [i, { i, u, at: T(one(x, 'pubDate')), title: one(x, 'title') || '' }]; })).values()].filter(x => /^[A-Z]{2,3}_CAP_\w+\.xml$/.test(x.i) && x.at); if (!L.length) throw new Error('SAWS：一覧が空です');
  const msg = {}; let bad = 0; const near = L.filter(x => now - x.at < 7 * DAY).sort((a, b) => a.at - b.at).slice(-90);
  await pool(near, 3, async x => { const old = (st.msg || {})[x.i]; if (old && old.identifier) { msg[x.i] = old; return; } if (now - x.at > 2 * DAY && old) { msg[x.i] = old; return; }
    try { const m = trim(await get(x.u.replace(/^http:/, 'https:'))); m.at = T(m.sent) || x.at; msg[x.i] = m; } catch (e) { bad++; msg[x.i] = { at: x.at, title: x.title }; } });
  if (bad) log('南アフリカ：読めない電文 ' + bad + '通'); return msg;
}
/** 2か国を読み、{ 国: { ok, items } } を返す。読めないときは、60分までは前の控えから出す */
export async function direct({ dir = 'data', fetch: f = fetch, now = Date.now(), log = console.log, hazard }) {
  const file = path.join(dir, 'direct.json'); let p = {}; try { p = JSON.parse(await readFile(file, 'utf8')); } catch (e) {}
  const stop = Date.now() + 70000, get = async u => { if (Date.now() > stop) throw new Error('時間切れ'); const r = await f(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(25000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }, o = { v: 1 }, out = {};
  await Promise.all([['BR', readBr, activeBr, 'direct-inmet'], ['ZA', readZa, activeZa, 'direct-saws']].map(async ([c, read, active, src]) => {
    const st = o[c] = p[c] || {}; try { o[c] = { at: now, msg: await read(st, get, now, log) }; } catch (e) { o[c] = { ...st, err: String((e && e.message) || e).slice(0, 160) }; log(COVER[c][0] + '：読めませんでした（' + o[c].err + '）'); }
    const ok = !!o[c].at && now - o[c].at <= HOLD; out[c] = { ok, items: ok ? group(active(o[c], now), now, hazard, src) : [] };
  }));
  await writeFile(file, JSON.stringify(o)); log('直接読む国：' + Object.entries(out).map(([c, v]) => c + (v.ok ? ' ' + v.items.length + '件' : ' 読めない')).join('、')); return out;
}
