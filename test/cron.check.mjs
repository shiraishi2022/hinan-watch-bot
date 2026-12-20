import assert from 'node:assert/strict';
const mod = await import(new URL('../cron/worker.js', import.meta.url));
const w = mod.default; const calls = [];
globalThis.fetch = async (url, init) => { calls.push({ url, init }); return { ok: calls.status ? false : true, status: calls.status || 204, headers: { get: k => k === 'github-authentication-token-expiration' ? '2027-12-20 00:00:00 UTC' : null }, text: async () => '{"message":"Bad credentials"}' }; };
// 5分ごと：post.yml だけ
await w.scheduled({ scheduledTime: Date.parse('2026-12-20T04:18:00Z') }, { GITHUB_TOKEN: 'T' });
assert.equal(calls.length, 1); assert.match(calls[0].url, /hinan-watch-bot\/actions\/workflows\/post\.yml\/dispatches$/);
assert.equal(calls[0].init.headers.authorization, 'Bearer T'); assert.equal(JSON.parse(calls[0].init.body).ref, 'main');
// 週1回：日曜 18:18 UTC は token.yml も
calls.length = 0; await w.scheduled({ scheduledTime: Date.parse('2026-12-20T18:18:00Z') }, { GITHUB_TOKEN: 'T' });
assert.deepEqual(calls.map(c => c.url.split('/').slice(-2)[0]), ['post.yml', 'token.yml']);
calls.length = 0; await w.scheduled({ scheduledTime: Date.parse('2026-12-20T18:23:00Z') }, { GITHUB_TOKEN: 'T' }); assert.equal(calls.length, 1);
calls.length = 0; await w.scheduled({ scheduledTime: Date.parse('2026-12-21T18:18:00Z') }, { GITHUB_TOKEN: 'T' }); assert.equal(calls.length, 1);
// 鍵がない・無効
await assert.rejects(w.scheduled({ scheduledTime: Date.now() }, {}), /GITHUB_TOKEN/);
calls.status = 401; await assert.rejects(w.scheduled({ scheduledTime: Date.now() }, { GITHUB_TOKEN: 'T' }), /鍵が無効か期限切れ/);
// 開いただけでは何も動かさない
calls.length = 0; delete calls.status; const r = await w.fetch(); assert.equal(calls.length, 0); assert.match(await r.text(), /時計/);
console.log('worker tests OK');
