// Bluesky への投稿（公式の公開 API「AT Protocol」を使う。無料で、審査はない）。
// 使う鍵は「アプリパスワード」（Bluesky の設定で発行・取り消しができる、投稿用の別の鍵）。本来のパスワードは使わない。
// 鍵は環境変数から受け取り、記録や表示には出さない。
// 投稿の手順：ログイン → 画像を渡す → 投稿を1件書く。画像は直接渡すので、外の置き場は要らない。
import { readFile } from 'node:fs/promises';
import { IgError as PostError } from './instagram.mjs';

const POST = 'app.bsky.feed.post', PROFILE = 'app.bsky.actor.profile', LINK = 'app.bsky.actor.link';
export const MAX_TEXT = 300, MAX_IMAGE = 1000000;
const seg = new Intl.Segmenter('ja', { granularity: 'grapheme' });
export const graphemes = s => [...seg.segment(String(s))].length;   // Bluesky の字数の数え方（見た目の1文字を1と数える）
export const isAppPassword = s => /^[a-z0-9]{4}(-[a-z0-9]{4}){3}$/i.test(String(s || '').trim());

/** 本文の中のアドレスとハッシュタグを、押せるようにするための目印（位置は UTF-8 のバイト数で数える）。link：本文のアドレスと同じサイトの中で、実際に開くページ（引数つき） */
export function facets(text, link) {
  const out = [], at = i => Buffer.byteLength(text.slice(0, i), 'utf8');
  const add = (i, s, f) => out.push({ index: { byteStart: at(i), byteEnd: at(i) + Buffer.byteLength(s, 'utf8') }, features: [f] }), to = u => link && new URL(link).origin === new URL(u).origin ? link : u;   // 別のサイトへは変えない（見た目と行き先が違うリンクにしない）
  for (const m of text.matchAll(/https:\/\/[A-Za-z0-9.\-/_%?=&]+/g)) add(m.index, m[0], { $type: 'app.bsky.richtext.facet#link', uri: to(m[0]) });
  for (const m of text.matchAll(/(?<=^|\s)#([\p{L}\p{N}_]+)/gu)) add(m.index, m[0], { $type: 'app.bsky.richtext.facet#tag', tag: m[1] });
  return out.sort((a, b) => a.index.byteStart - b.index.byteStart);
}

export function client(io, handle, password, opts) {
  const host = ((opts && opts.service) || 'https://bsky.social').replace(/\/+$/, ''), id0 = String(handle || '').trim().replace(/^@/, '').toLowerCase(), pw = String(password || '').trim();
  let ses = null;
  const scrub = s => { let t = String(s == null ? '' : s); for (const k of [pw, ses && ses.accessJwt, ses && ses.refreshJwt]) if (k) t = t.split(k).join('***'); return t; };

  async function xrpc(method, name, { query, body, bytes, type, open } = {}) {
    const c = new AbortController(), tm = setTimeout(() => c.abort(), 30000), q = query ? '?' + new URLSearchParams(query) : '';
    const headers = { accept: 'application/json' }; if (!open) headers.authorization = 'Bearer ' + ses.accessJwt;
    if (method === 'POST') headers['content-type'] = type || 'application/json';
    let r, text;
    try { r = await io.fetch(host + '/xrpc/' + name + q, { method, headers, signal: c.signal, ...(method === 'POST' ? { body: bytes || JSON.stringify(body) } : {}) }); text = await r.text(); }
    catch (e) { throw new PostError('Bluesky につながりません: ' + scrub(e && e.name === 'AbortError' ? '時間切れ' : e && e.message), { network: true }); }
    finally { clearTimeout(tm); }
    let j = null; try { j = JSON.parse(text); } catch (e) {}
    if (!r.ok || !j) {
      const kind = (j && j.error) || '';
      throw new PostError('Bluesky からのエラー: ' + scrub([kind, j && j.message].filter(Boolean).join(' ') || 'HTTP ' + r.status), { status: r.status, kind, ...(r.status >= 500 ? { network: true } : {}) });
    }
    return j;
  }

  return {
    async login() {
      if (!isAppPassword(pw)) throw new PostError('BSKY_APP_PASSWORD がアプリパスワードの形（xxxx-xxxx-xxxx-xxxx）ではありません。本来のパスワードは入れず、Bluesky の設定でアプリパスワードを発行してください。', { config: true });
      const s = await xrpc('POST', 'com.atproto.server.createSession', { open: true, body: { identifier: id0, password: pw } });
      if (s.active === false) throw new PostError('Bluesky のアカウント（' + s.handle + '）が停止しています（' + (s.status || '理由は不明') + '）。Bluesky の画面で確かめてください。', { config: true });
      ses = s; return { id: s.did, username: s.handle };
    },
    // 最近の投稿の、本文と画像の代替テキスト（二重投稿の防止に使う。投稿番号は代替テキストの最後にある）
    async recent(did, n) {
      const j = await xrpc('GET', 'com.atproto.repo.listRecords', { query: { repo: did, collection: POST, limit: String(n || 30) } });
      return (j.records || []).map(r => { const v = r.value || {}; return [v.text, ...((v.embed && v.embed.images) || []).map(i => i.alt)].filter(Boolean).join('\n'); });
    },
    // プロフィールに「自動投稿のアカウント」の印がなければ付ける（ほかの項目は変えない）
    async markBot(did) {
      let cur = null;
      try { cur = await xrpc('GET', 'com.atproto.repo.getRecord', { query: { repo: did, collection: PROFILE, rkey: 'self' } }); }
      catch (e) { if (e.kind !== 'RecordNotFound') throw e; }
      const v = (cur && cur.value) || {}, vals = (v.labels && v.labels.values) || [];
      if (vals.some(x => x.val === 'bot')) return false;
      const record = { ...v, $type: PROFILE, labels: { $type: 'com.atproto.label.defs#selfLabels', values: [...vals, { val: 'bot' }] } };
      await xrpc('POST', 'com.atproto.repo.putRecord', { body: { repo: did, collection: PROFILE, rkey: 'self', record, swapRecord: cur ? cur.cid : null } });
      return true;
    },
    // 表示名・紹介文・リンクの題名を書き換える（写真などほかの項目は変えない）。変えたら true
    async setProfile(did, want) {
      const rec = async (collection, rkey) => { try { return await xrpc('GET', 'com.atproto.repo.getRecord', { query: { repo: did, collection, rkey } }); } catch (e) { if (e.kind !== 'RecordNotFound') throw e; return null; } };
      const put = (collection, rkey, record, cid) => xrpc('POST', 'com.atproto.repo.putRecord', { body: { repo: did, collection, rkey, record, swapRecord: cid } });
      const cur = await rec(PROFILE, 'self'), v = (cur && cur.value) || {}, links = [];
      for (const l of v.links || []) {
        const rkey = String(l.uri).split('/').pop(), r = await rec(LINK, rkey); if (!r) continue; let cid = r.cid;
        const url = want.linkTo || r.value.url;
        if (want.linkUrl.test(r.value.url || '') && (r.value.title !== want.linkTitle || r.value.url !== url)) cid = (await put(LINK, rkey, { ...r.value, title: want.linkTitle, url }, r.cid)).cid;
        links.push({ ...l, cid });
      }
      const record = { ...v, $type: PROFILE, displayName: want.displayName, description: want.description, ...(v.links ? { links } : {}) };
      if (JSON.stringify(record) === JSON.stringify(v)) return false;
      await put(PROFILE, 'self', record, cur ? cur.cid : null); return true;
    },
    async post(did, job) {
      if (graphemes(job.text) > MAX_TEXT) throw new PostError('本文が' + MAX_TEXT + '文字を超えています');
      const bytes = job.bytes || await readFile(job.file);
      if (bytes.length > MAX_IMAGE) throw new PostError('画像が大きすぎます（' + bytes.length + 'バイト）');
      const up = await xrpc('POST', 'com.atproto.repo.uploadBlob', { bytes, type: 'image/jpeg' });
      const record = { $type: POST, text: job.text, facets: facets(job.text, job.link), langs: [job.lang || 'ja'], createdAt: new Date(io.now()).toISOString(),
        embed: { $type: 'app.bsky.embed.images', images: [{ alt: job.alt, image: up.blob, aspectRatio: { width: 1080, height: 1350 } }] } };
      const r = await xrpc('POST', 'com.atproto.repo.createRecord', { body: { repo: did, collection: POST, record } });
      return { media: r.uri, permalink: 'https://bsky.app/profile/' + did + '/post/' + String(r.uri).split('/').pop() };
    }
  };
}
