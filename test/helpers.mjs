// テスト用：気象庁のフィードと同じ形の、架空のデータを作る
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
let seq = 0;

/** 1件の発表。time は日本時間の 'YYYY-MM-DDTHH:MM' */
export function entry(title, author, head, text, time, id) {
  seq += 1;
  return { title, author, content: (head ? '【' + head + '】' : '') + text, updated: time.length === 16 ? time + ':00+09:00' : time, id: id || ('https://www.data.jma.go.jp/developer/xml/data/' + time.replace(/\D/g, '').slice(0, 14).padEnd(14, '0') + '_0_TEST' + String(seq).padStart(4, '0') + '_000000.xml') };
}
export function atom(entries) {
  return '<?xml version="1.0" encoding="utf-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom" lang="ja">\n<title>高頻度（随時）</title>\n<updated>2026-12-20T09:00:00+09:00</updated>\n'
    + entries.map(e => '<entry>\n<title>' + esc(e.title) + '</title>\n<id>' + esc(e.id) + '</id>\n<updated>' + e.updated + '</updated>\n<author><name>' + esc(e.author) + '</name></author>\n<link type="application/xml" href="' + esc(e.id) + '"/>\n<content type="text">' + esc(e.content) + '</content>\n</entry>').join('\n') + '\n</feed>\n';
}
export const warn = (pref, office, text, time) => entry('気象特別警報・警報・注意報', office, pref + '気象警報・注意報', text, time);
export const ms = t => Date.parse(t.length === 16 ? t + ':00+09:00' : t);

/** 電文の本体（確認用）。status は 通常・訓練・試験 */
export function detail(title, status, infoType, extra) {
  return '<?xml version="1.0" encoding="UTF-8"?>\n<Report xmlns="http://xml.kishou.go.jp/jmaxml1/" xmlns:jmx="http://xml.kishou.go.jp/jmaxml1/">\n<Control><Title>' + esc(title) + '</Title><DateTime>2026-12-20T00:00:00Z</DateTime><Status>' + status + '</Status><EditorialOffice>気象庁本庁</EditorialOffice><PublishingOffice>気象庁</PublishingOffice></Control>\n'
    + '<Head xmlns="http://xml.kishou.go.jp/jmaxml1/informationBasis1/"><Title>' + esc(title) + '</Title><InfoType>' + (infoType || '発表') + '</InfoType></Head>\n' + (extra || '') + '</Report>\n';
}
/** 津波警報・注意報・予報の本体。areas は [予報区の名前, 種類の名前] の並び */
export function tsunamiBody(areas) {
  return '<Body xmlns="http://xml.kishou.go.jp/jmaxml1/body/seismology1/"><Tsunami><Forecast>' + areas.map(a => '<Item><Area><Name>' + esc(a[0]) + '</Name><Code>100</Code></Area><Category><Kind><Name>' + esc(a[1]) + '</Name><Code>51</Code></Kind></Category></Item>').join('') + '</Forecast></Tsunami></Body>\n';
}
/** 地震情報一覧（list.json）の1件 */
export function quake(eid, ttl, at, o) {
  return { ctt: (o.ctt || eid), eid, rdt: at + ':00+09:00', ttl, ift: '発表', ser: '1', at: at + ':00+09:00', anm: o.anm || '', cod: o.cod || '', mag: o.mag || '', maxi: o.maxi || '', int: o.int || [], json: eid + '.json', en_ttl: '', en_anm: o.en_anm || '' };
}

// ---- にせの通信：気象庁と Instagram の代わりに、決めておいた答えを返す ----
const res = (status, body, type) => ({ ok: status >= 200 && status < 300, status, headers: { get: k => (k.toLowerCase() === 'content-type' ? (type || 'application/json') : null) }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)), json: async () => (typeof body === 'string' ? JSON.parse(body) : body), body: null });

/**
 * @param w { now, feeds:{名前:xml}, quakes:[…], details:{url:xml}, ig:{…} }  テストの途中で書き換えてよい
 */
export function fakeIo(w) {
  w.calls = []; w.ig = { username: 'hinan.watch', userId: '17841400000000001', used: 0, total: 100, captions: [], status: ['FINISHED'], next: 1000, ...(w.ig || {}) };
  w.posted = []; w.pushed = []; w.rendered = [];
  const io = {
    now: () => w.now,
    sleep: async ms => { w.slept = (w.slept || 0) + ms; },
    fetch: async (url, init) => {
      init = init || {}; const method = init.method || 'GET', u = new URL(url);
      w.calls.push({ method, url, auth: (init.headers && init.headers.authorization) || '', body: init.body || '' });
      if (u.host === 'www.data.jma.go.jp' && u.pathname.startsWith('/developer/xml/feed/')) {
        const name = u.pathname.split('/').pop().replace('.xml', '');
        if (w.feedFail && w.feedFail.includes(name)) return res(500, 'error', 'text/plain');
        const xml = w.feeds[name] != null ? w.feeds[name] : (name.endsWith('_l') ? w.feeds[name.slice(0, -2)] : null);
        return xml == null ? res(404, '', 'text/plain') : res(200, xml, 'application/xml');
      }
      if (u.host === 'www.data.jma.go.jp' && u.pathname.startsWith('/developer/xml/data/')) {
        if (w.detailFail) return res(503, '', 'text/plain');
        const xml = (w.details || {})[url]; return res(200, xml != null ? xml : detail('x', '通常', '発表'), 'application/xml');
      }
      if (u.host === 'www.jma.go.jp' && u.pathname === '/bosai/quake/data/list.json') return res(200, w.quakes || []);
      if (u.host === 'graph.instagram.com' || u.host === 'graph.facebook.com') {
        const g = w.ig, p = u.pathname.replace(/^\/v\d+\.\d+/, ''), fb = u.host === 'graph.facebook.com';
        if (fb !== !!g.facebook) return res(400, { error: { message: 'Invalid OAuth access token - Cannot parse access token', type: 'OAuthException', code: 190 } });   // 鍵の種類と入口が合っていない
        if (g.tokenBad) return res(400, { error: { message: 'Error validating access token: Session has expired', type: 'OAuthException', code: 190 } });
        if (p === '/refresh_access_token') return res(200, { access_token: g.refreshTo || 'NEWTOKEN', token_type: 'bearer', expires_in: 5183944 });
        if (init.headers.authorization !== 'Bearer ' + g.token) return res(400, { error: { message: 'Invalid OAuth access token', type: 'OAuthException', code: 190 } });
        if (p === '/me' && !fb) return res(200, { data: [{ user_id: g.userId, username: g.username }] });
        if (p === '/me/assigned_instagram_accounts' && fb) return res(200, { data: (g.accounts || [{ id: g.userId, username: g.username }]).map(a => (g.noUsernameField ? { id: a.id } : a)) });
        if (p === '/debug_token' && fb) return g.debugFail ? res(400, { error: { message: 'cannot debug', code: 100 } }) : res(200, { data: { is_valid: true, expires_at: g.expiresAt == null ? 0 : g.expiresAt } });
        if (fb && (g.accounts || []).some(a => p === '/' + a.id) && u.searchParams.get('fields') === 'username') return res(200, { username: (g.accounts.find(a => p === '/' + a.id) || {}).username, id: p.slice(1) });
        if (p === '/' + g.userId + '/content_publishing_limit') return res(200, { data: [{ quota_usage: g.used, config: { quota_total: g.total, quota_duration: 86400 } }] });
        if (p === '/' + g.userId + '/media' && method === 'GET') return res(200, { data: g.captions.map((c, i) => ({ id: String(i), caption: c, timestamp: '2026-12-20T00:00:00+0000' })) });
        if (p === '/' + g.userId + '/media' && method === 'POST') { const b = JSON.parse(init.body); if (g.createFail) return res(400, { error: { message: 'Only photo or video can be accepted as media type.', type: 'OAuthException', code: 9004 } }); g.next += 1; g['c' + g.next] = b; return res(200, { id: String(g.next) }); }
        if (p === '/' + g.userId + '/media_publish' && method === 'POST') { const b = JSON.parse(init.body), c = g['c' + b.creation_id]; if (!c) return res(400, { error: { message: 'bad container', code: 100 } }); g.used += 1; g.captions.unshift(c.caption); w.posted.push(c); return res(200, { id: 'M' + b.creation_id }); }
        if (/^\/M\d+$/.test(p)) return res(200, { permalink: 'https://www.instagram.com/p/TEST' + p.slice(2) + '/', id: p.slice(1) });
        if (/^\/\d+$/.test(p)) { const s = g.status.length > 1 ? g.status.shift() : g.status[0]; return res(200, { status_code: s, id: p.slice(1) }); }
        return res(404, { error: { message: 'Unsupported get request', code: 100 } });
      }
      throw new Error('テストで想定していない通信: ' + url);
    },
    render: async (jobs, dir) => { w.rendered.push(...jobs); const fs = await import('node:fs/promises'), path = await import('node:path'); await fs.mkdir(dir, { recursive: true }); return Promise.all(jobs.map(async j => { const file = path.join(dir, j.id + '.jpg'); await fs.writeFile(file, 'jpg'); return { id: j.id, file, bytes: 3, check: { over: [], fontOk: true } }; })); },
    push: async (io2, files, env) => { w.pushed.push(...files.map(f => f.id)); if (w.pushFail) throw new Error('push failed'); return { sha: 'abc123', urls: Object.fromEntries(files.map(f => [f.id, 'https://raw.githubusercontent.com/test/repo/abc123/' + f.id + '.jpg'])) }; }
  };
  return io;
}
