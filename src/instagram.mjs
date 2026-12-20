// Instagram への投稿（Meta の公式 API を使う）。
// 鍵（アクセストークン）は環境変数から受け取り、記録や表示には出さない。
//
// Meta の API には入口が2つあり、鍵の種類で決まる。鍵の先頭の文字で見分ける（IG_API で指定もできる）。
//   facebook  … 新しく作ったアプリの方式（管理画面の「API setup with Unified login」で発行した鍵）。graph.facebook.com
//   instagram … 以前からあるアプリの方式（「API setup with Instagram login」で発行した鍵、IG で始まる）。graph.instagram.com
// 投稿の手順（入れ物を作る → 準備を待つ → 公開する）はどちらも同じ。
const HOSTS = { instagram: 'https://graph.instagram.com', facebook: 'https://graph.facebook.com' };
export const flavorOf = (token, opt) => (opt === 'instagram' || opt === 'facebook') ? opt : (/^IG/.test(String(token)) ? 'instagram' : 'facebook');

export class IgError extends Error {
  constructor(message, o) { super(message); this.name = 'IgError'; Object.assign(this, o); }
  get auth() { return this.code === 190 || this.status === 401; }                       // 鍵が無効・期限切れ
  get limited() { return this.code === 4 || this.code === 17 || this.code === 32 || this.code === 613 || this.code === 9 || this.status === 429; }   // 回数の上限
}

export function client(io, token, opts) {
  const flavor = flavorOf(token, opts && opts.api), HOST = HOSTS[flavor];
  const base = HOST + ((opts && opts.version) ? '/' + opts.version : '');
  const scrub = s => String(s == null ? '' : s).split(token).join('***');

  async function api(method, path, params) {
    const c = new AbortController(), tm = setTimeout(() => c.abort(), 30000);
    let url = base + path, init = { method, signal: c.signal, headers: { authorization: 'Bearer ' + token, accept: 'application/json' } };
    if (method === 'GET') { const q = new URLSearchParams(params || {}).toString(); if (q) url += '?' + q; }
    else { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(params || {}); }
    let r, body;
    try { r = await io.fetch(url, init); body = await r.text(); }
    catch (e) { throw new IgError('Instagram につながりません: ' + scrub((e && e.name === 'AbortError') ? '時間切れ' : e && e.message), { network: true }); }
    finally { clearTimeout(tm); }
    let j = null; try { j = JSON.parse(body); } catch (e) {}
    if (!r.ok || !j || j.error) {
      const er = (j && j.error) || {};
      throw new IgError('Instagram からのエラー: ' + scrub(er.message || ('HTTP ' + r.status)), { status: r.status, code: er.code, subcode: er.error_subcode, type: er.type });
    }
    return j;
  }

  return {
    flavor,
    // この鍵で投稿できるアカウントのうち、名前が want のもの。なければ id を空にして、見つかった名前を返す
    async account(want) {
      const w = String(want || '').toLowerCase();
      if (flavor === 'instagram') {
        const j = await api('GET', '/me', { fields: 'user_id,username' }), m = Array.isArray(j.data) ? j.data[0] || {} : j, name = m.username || '';
        return { id: name.toLowerCase() === w ? String(m.user_id || m.id || '') : '', username: name || '不明' };
      }
      const j = await api('GET', '/me/assigned_instagram_accounts', { fields: 'id,username' });
      const list = (j.data || []).map(a => ({ id: String(a.id || ''), username: a.username || '' })).filter(a => a.id);
      for (const a of list) if (!a.username) { try { a.username = (await api('GET', '/' + a.id, { fields: 'username' })).username || ''; } catch (e) { if (e.auth) throw e; } }
      const hit = list.find(a => a.username.toLowerCase() === w);
      return hit || { id: '', username: list.map(a => a.username || a.id).join('、') || 'この鍵に結びついたアカウントなし' };
    },
    // 鍵がいつまで使えるか（facebook の方式）。{ never } か { expiresAt }、分からなければ null
    async expiry() {
      try { const d = (await api('GET', '/debug_token', { input_token: token })).data || {}; if (d.expires_at === 0) return { never: true }; if (d.expires_at > 0) return { expiresAt: d.expires_at * 1000 }; } catch (e) { if (e.auth) throw e; }
      return null;
    },
    // 24時間の投稿数の上限と、いまの使用数
    async limit(id) { const j = await api('GET', '/' + id + '/content_publishing_limit', { fields: 'quota_usage,config' }), d = (j.data && j.data[0]) || {}; return { used: d.quota_usage | 0, total: (d.config && d.config.quota_total) || 50 }; },
    // 最近の投稿の説明文（二重投稿の防止に使う）
    async recent(id, n) { const j = await api('GET', '/' + id + '/media', { fields: 'caption,timestamp', limit: String(n || 30) }); return (j.data || []).map(m => m.caption || ''); },
    async createImage(id, image_url, caption, alt_text) { return String((await api('POST', '/' + id + '/media', { image_url, caption, alt_text })).id); },
    async status(containerId) { return (await api('GET', '/' + containerId, { fields: 'status_code' })).status_code; },
    async publish(id, creation_id) { return String((await api('POST', '/' + id + '/media_publish', { creation_id })).id); },
    async permalink(mediaId) { try { return (await api('GET', '/' + mediaId, { fields: 'permalink' })).permalink || ''; } catch (e) { return ''; } },
    // 鍵の期限を延ばす（発行から24時間たっていて、まだ切れていないもの）。新しい鍵と、残りの秒数を返す
    async refresh() {
      if (flavor !== 'instagram') throw new IgError('この種類の鍵は、ここからは延ばせません', { unsupported: true });
      const c = new AbortController(), tm = setTimeout(() => c.abort(), 30000);
      try {
        const r = await io.fetch(HOST + '/refresh_access_token?grant_type=ig_refresh_token&access_token=' + encodeURIComponent(token), { signal: c.signal });
        const j = await r.json().catch(() => null);
        if (!r.ok || !j || j.error || !j.access_token) { const er = (j && j.error) || {}; throw new IgError('鍵の更新に失敗しました: ' + scrub(er.message || ('HTTP ' + r.status)), { status: r.status, code: er.code }); }
        return { token: j.access_token, expiresIn: j.expires_in | 0 };
      } catch (e) { if (e instanceof IgError) throw e; throw new IgError('鍵の更新に失敗しました: ' + scrub(e && e.message), { network: true }); }
      finally { clearTimeout(tm); }
    }
  };
}

/** 画像を1枚投稿する。入れ物を作る → 準備ができるのを待つ → 公開する */
export async function postImage(io, ig, id, job) {
  const container = await ig.createImage(id, job.url, job.caption, job.alt);
  const waits = [2, 4, 8, 15, 30, 60, 60, 60, 60];   // 合計およそ5分まで
  let st = '';
  for (let i = 0; ; i++) {
    st = await ig.status(container);
    if (st === 'FINISHED') break;
    if (st === 'ERROR' || st === 'EXPIRED') throw new IgError('画像の受け付けに失敗しました（' + st + '）', { container });
    if (i >= waits.length) throw new IgError('画像の準備が終わりませんでした（' + st + '）', { container });
    await io.sleep(waits[i] * 1000);
  }
  const media = await ig.publish(id, container);
  return { media, permalink: await ig.permalink(media) };
}
