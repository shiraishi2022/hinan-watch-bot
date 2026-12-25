import test from 'node:test'; import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises'; import { execFileSync } from 'node:child_process'; import { tmpdir } from 'node:os'; import path from 'node:path';
import { fetchDays, daysBetween, repack, KEEP, SETS } from '../tools/dmdata/fetch.mjs';

async function tarball() {
  const d = await mkdtemp(path.join(tmpdir(), 't-')), s = path.join(d, 's'); await mkdir(s);
  for (const n of ['telegrams.json', 'VPWW54_JPTI_20260813080112514_0c1f04f.xml', 'VPWW54_JPTI_20260813080112514_0c1f04f.json', 'VXWW50_JPTI_20260813080212514_1c1f04f.xml', 'VPFD51_JPTI_20260813080212514_2c1f04f.xml', 'VPWP50_JPTI_20260813080212514_3c1f04f.xml']) await writeFile(path.join(s, n), '<' + n + '>');
  execFileSync('tar', ['-czf', path.join(d, 'a.tgz'), '-C', s, '.']); return readFile(path.join(d, 'a.tgz'));
}
const res = (status, body, headers = {}) => new Response(body, { status, headers });

test('DMDATA：控えていない日だけを取り、要る XML だけを残し、鍵は決まった送り先にだけ付ける', async () => {
  const buf = await tarball(), calls = [], sleeps = [], logs = [], out = await mkdtemp(path.join(tmpdir(), 'o-')); let busy = 1;
  const fetchFn = async (url, o) => {
    calls.push([url, !!o.headers?.Authorization]); const u = new URL(url);
    if (u.host === 'api.dmdata.jp') return u.searchParams.get('cursorToken') ? res(200, JSON.stringify({ status: 'ok', items: [{ id: 'aa1', classification: 'telegram.weather', date: '2026-08-12' }] }))
      : res(200, JSON.stringify({ status: 'ok', nextToken: 'n', items: [{ id: 'aa3', classification: 'telegram.weather', date: '2026-08-14' }, { id: 'aa2', classification: 'telegram.weather', date: '2026-08-13' }] }));
    if (u.host === 'data.api.dmdata.jp') return busy-- > 0 ? res(429, '') : res(302, null, { location: 'https://files.example.com/x' });
    return res(200, buf);
  };
  const r = await fetchDays({ days: daysBetween('2026-08-12', '2026-08-15'), have: new Set(['2026-08-12']), key: 'SECRET', outDir: out, max: 1, io: { fetchFn, sleep: async ms => { sleeps.push(ms); } }, log: s => logs.push(s) });
  assert.deepEqual(r, { got: 1, left: 1, missing: ['2026-08-15'] });
  assert.equal(new URL(calls[0][0]).searchParams.get('datetime'), '2026-08-12~2026-08-16');   // 端の日を落とさないよう、前後1日ずつ広く聞く
  assert.ok(calls.every(([u, auth]) => auth === /^https:\/\/(data\.)?api\.dmdata\.jp\//.test(u))); assert.ok(calls.some(([u]) => u.includes('example')));
  assert.ok(calls.every(([u]) => !u.includes('SECRET')) && !logs.join().includes('SECRET')); assert.ok(sleeps.includes(20000));
  assert.deepEqual(execFileSync('tar', ['-tJf', path.join(out, 'telegrams/2026-08/2026-08-14.tar.xz')]).toString().trim().split('\n'), ['VPWW54_JPTI_20260813080112514_0c1f04f.xml', 'VXWW50_JPTI_20260813080212514_1c1f04f.xml']);
  assert.equal(JSON.parse(await readFile(path.join(out, 'telegrams/2026-08/2026-08-14.json'))).kept, 2);
});

test('DMDATA：鍵がない・権限がない・日付がおかしいときは、理由を言って止まる', async () => {
  const io = { fetchFn: async () => res(403, ''), sleep: async () => {} };
  await assert.rejects(fetchDays({ days: ['2026-08-13'], have: new Set(), key: '', outDir: 'x', io }), /登録されていません/);
  await assert.rejects(fetchDays({ days: ['2026-08-13'], have: new Set(), key: 'k', outDir: 'x', io }), /archive\.list/);
  const said = { fetchFn: async () => res(403, JSON.stringify({ status: 'error', error: { message: 'Insufficient scope for archive.list SECRET.', code: 403 } })), sleep: async () => {} };
  await assert.rejects(fetchDays({ days: ['2026-08-13'], have: new Set(), key: 'SECRET', outDir: 'x', io: said }), e => /403 Insufficient scope for archive\.list \*\*\*/.test(e.message) && !e.message.includes('SECRET'));
  for (const [a, b] of [['2026-02-30', '2026-03-01'], ['x', '2026-03-01'], ['2026-03-02', '2026-03-01']]) assert.throws(() => daysBetween(a, b));
  assert.ok(!KEEP.test('../VPWW54_JPTI_1_a.xml'));
});

test('DMDATA：時系列予想（VPWP50）は別のフォルダに、それだけを控える', async () => {
  const out = await mkdtemp(path.join(tmpdir(), 'o-')), r = await repack(await tarball(), '2026-08-13', out, SETS.outlook);
  assert.deepEqual(r.types, { VPWP50: 1 }); assert.ok(!KEEP.test('VPWP50_JPTI_20260813080212514_3c1f04f.xml'));
  assert.deepEqual(execFileSync('tar', ['-tJf', path.join(out, 'outlook/2026-08/2026-08-13.tar.xz')]).toString().trim().split('\n'), ['VPWP50_JPTI_20260813080212514_3c1f04f.xml']);
});

test('DMDATA：地震・津波は、地震の区分で一覧を聞き、緊急地震速報を除いて別のフォルダに控える', async () => {
  const d = await mkdtemp(path.join(tmpdir(), 't-')), s = path.join(d, 's'), out = await mkdtemp(path.join(tmpdir(), 'o-')); await mkdir(s);
  const keep = ['VTSE41_RJTD_20240101072212000_0a1f04f.xml', 'VXSE51_RJTD_20240101071212000_1a1f04f.xml', 'VXSE53_RJTD_20240101072012000_2a1f04f.xml'];
  for (const n of [...keep, 'VXSE43_JPOS_20240101071012000_3a1f04f.xml', 'VXSE45_JPOS_20240101071012000_4a1f04f.xml', 'VXSE53_RJTD_20240101072012000_2a1f04f.json', 'VZSE40_RJTD_20240101072012000_5a1f04f.xml', 'IXAC41_RJTD_20240101072012000_6a1f04f.bin']) await writeFile(path.join(s, n), 'x');
  execFileSync('tar', ['-czf', path.join(d, 'a.tgz'), '-C', s, '.']); const buf = await readFile(path.join(d, 'a.tgz')), asked = [];
  const fetchFn = async url => { const u = new URL(url); if (u.host === 'data.api.dmdata.jp') return res(200, buf); asked.push(u.searchParams.get('classification'));
    return res(200, JSON.stringify({ status: 'ok', items: [{ id: 'q1', classification: 'telegram.earthquake', date: '2024-01-01' }, { id: 'w1', classification: 'telegram.weather', date: '2024-01-02' }] })); };
  const r = await fetchDays({ days: ['2024-01-01', '2024-01-02'], have: new Set(), key: 'K', outDir: out, set: SETS.quakes, io: { fetchFn, sleep: async () => {} }, log: () => {} });
  assert.deepEqual(asked, ['telegram.earthquake']); assert.deepEqual(r, { got: 1, left: 0, missing: ['2024-01-02'] });
  assert.deepEqual(execFileSync('tar', ['-tJf', path.join(out, 'quakes/2024-01/2024-01-01.tar.xz')]).toString().trim().split('\n'), keep);
});
