import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { TokenVerifier } from 'livekit-server-sdk';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { createMedia } from '../server/media.js';
import { createStore } from '../server/store.js';

const dataDir = mkdtempSync(path.join(tmpdir(), 'canli-sinif-'));
const env = {
  TEACHER_PASSWORD: 'cok-gizli-sifre', SESSION_SECRET: 'oturum', DATA_DIR: dataDir,
  LIVEKIT_API_KEY: 'key', LIVEKIT_API_SECRET: 'secret-secret-secret-secret-secret', MAX_STUDENTS: '3',
};
const config = loadConfig(env);
const PDF = Buffer.from('%PDF-1.7\nmerhaba');

let calls; let connected; let server; let base; let store;

/** Real tokens, recorded room calls. */
function fakeMedia() {
  const record = (name) => async (...args) => { calls.push([name, ...args]); };
  return {
    token: createMedia(config).token,
    ensureRoom: record('ensureRoom'), closeRoom: record('closeRoom'), setMetadata: record('setMetadata'),
    setMic: record('setMic'), setHand: record('setHand'), remove: record('remove'), send: record('send'),
    participants: async () => { await new Promise((r) => { setTimeout(r, 5); }); return connected; },
    roomExists: async () => false,
    readWebhook: async (body, auth) => { if (auth !== 'ok') throw new Error('bad'); return JSON.parse(body); },
  };
}
const last = (name) => calls.findLast(([n]) => n === name);

function browser() {
  const jar = new Map();
  return async (method, url, body, headers = {}) => {
    const raw = Buffer.isBuffer(body);
    const res = await fetch(base + url, {
      method,
      body: raw ? body : body && JSON.stringify(body),
      headers: {
        ...(body && { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' }),
        Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
        ...headers,
      },
    });
    for (const c of res.headers.getSetCookie()) {
      const [, k, v] = c.match(/^([^=]+)=([^;]*)/);
      jar.set(k, v);
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body: json, text, headers: res.headers };
  };
}
async function teacher() {
  const t = browser();
  assert.equal((await t('POST', '/api/login', { password: env.TEACHER_PASSWORD })).status, 200);
  return t;
}
async function lesson(t, extra = {}) {
  const { status, body } = await t('POST', '/api/lessons', { title: 'Fizik', startsAt: '2027-01-05T18:00:00Z', ...extra });
  assert.equal(status, 201);
  return `/api/lessons/${body.id}`;
}
async function student(url, name = 'Ayşe', code) {
  const s = browser();
  assert.equal((await s('POST', `${url}/enter`, { name, code })).status, 200);
  return s;
}
const claims = async (res) => new TokenVerifier('key', env.LIVEKIT_API_SECRET).verify(res.body.token);

beforeEach(async () => {
  calls = []; connected = [];
  server?.close(); store?.close();
  store = createStore(':memory:');
  server = createApp({ config, store, media: fakeMedia() }).listen(0);
  await new Promise((r) => { server.once('listening', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); server.closeAllConnections(); rmSync(dataDir, { recursive: true }); });

test('teacher endpoints reject strangers, wrong passwords and forged cookies', async () => {
  const b = browser();
  assert.equal((await b('GET', '/api/lessons')).status, 401);
  assert.equal((await b('POST', '/api/login', { password: 'yanlis' })).status, 401);
  assert.equal((await b('GET', '/api/lessons', null, { Cookie: 'teacher=eyJyb2xlIjoidGVhY2hlciJ9.x' })).status, 401);
});

test('password guessing is limited', async () => {
  const b = browser();
  for (let i = 0; i < 10; i += 1) await b('POST', '/api/login', { password: 'x' });
  assert.equal((await b('POST', '/api/login', { password: env.TEACHER_PASSWORD })).status, 429);
});

test('lesson needs a title and a time, and its public view hides the code', async () => {
  const t = await teacher();
  assert.equal((await t('POST', '/api/lessons', { title: ' ', startsAt: '2027-01-01' })).status, 400);
  assert.equal((await t('POST', '/api/lessons', { title: 'x', startsAt: 'yarın' })).status, 400);
  const url = await lesson(t, { code: 'elma' });
  const { body } = await browser()('GET', url);
  assert.equal(body.needsCode, true);
  assert.ok(!JSON.stringify(body).includes('elma'));
});

test('entry code is enforced', async () => {
  const url = await lesson(await teacher(), { code: 'elma' });
  const s = browser();
  assert.equal((await s('POST', `${url}/enter`, { name: 'Ali', code: 'armut' })).status, 403);
  assert.equal((await s('POST', `${url}/token`)).status, 401);
  assert.equal((await s('POST', `${url}/enter`, { name: 'Ali', code: 'elma' })).status, 200);
});

test('student waits until the lesson starts, then gets a token without publish rights', async () => {
  const t = await teacher();
  const url = await lesson(t);
  const s = await student(url);
  assert.equal((await s('POST', `${url}/token`)).status, 409);
  await t('POST', `${url}/start`);
  const { video, name } = await claims(await s('POST', `${url}/token`));
  assert.equal(name, 'Ayşe');
  assert.equal(video.canPublish, false);
  assert.equal(video.canPublishData, false);
  const own = await claims(await t('POST', `${url}/token`, {}, { 'X-Role': 'teacher' }));
  assert.equal(own.video.canPublish, true);
  assert.equal(own.sub, 'teacher');
});

test('a student cannot claim the teacher role', async () => {
  const t = await teacher();
  const url = await lesson(t);
  await t('POST', `${url}/start`);
  const s = await student(url);
  assert.notEqual((await claims(await s('POST', `${url}/token`, {}, { 'X-Role': 'teacher' }))).sub, 'teacher');
  for (const action of ['start', 'end', 'students/x/mic', 'students/x/remove', 'files']) {
    assert.equal((await s('POST', `${url}/${action}`, {})).status, 401, action);
  }
});

test('capacity holds when students join at the same moment, and the teacher always fits', async () => {
  const t = await teacher();
  const url = await lesson(t);
  await t('POST', `${url}/start`);
  connected = ['teacher', 's-already'];
  const group = await Promise.all(['Ali', 'Can', 'Ece', 'Efe'].map((n) => student(url, n)));
  const results = await Promise.all(group.map((s) => s('POST', `${url}/token`)));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 200, 409, 409]);
  const seated = group[results.findIndex((r) => r.status === 200)];
  assert.equal((await seated('POST', `${url}/token`)).status, 200, 'reload keeps the seat');
  assert.equal((await t('POST', `${url}/token`, {}, { 'X-Role': 'teacher' })).status, 200);
});

test('a removed student cannot return, even with a token they still hold', async () => {
  const t = await teacher();
  const url = await lesson(t);
  await t('POST', `${url}/start`);
  const s = await student(url);
  const { sub } = await claims(await s('POST', `${url}/token`));
  assert.equal((await t('POST', `${url}/students/${sub}/remove`, {})).status, 200);
  assert.equal((await s('POST', `${url}/token`)).status, 403);
  assert.equal((await s('POST', `${url}/enter`, { name: 'Başka' })).status, 403);
  calls = [];
  const event = { event: 'participant_joined', room: { name: url.split('/').pop() }, participant: { identity: sub } };
  assert.equal((await s('POST', '/api/webhook', event, { Authorization: 'sahte' })).status, 401);
  assert.equal(calls.length, 0);
  await s('POST', '/api/webhook', event, { Authorization: 'ok' });
  assert.equal(last('remove')[2], sub);
});

test('teacher grants and revokes a microphone', async () => {
  const t = await teacher();
  const url = await lesson(t);
  await t('POST', `${url}/students/s-1/mic`, { on: true });
  assert.deepEqual(last('setMic').slice(2), ['s-1', true]);
  await t('POST', `${url}/students/s-1/mic`, { on: false });
  assert.deepEqual(last('setMic').slice(2), ['s-1', false]);
});

test('files are checked by content and served only to people in the lesson', async () => {
  const t = await teacher();
  const url = await lesson(t);
  assert.equal((await t('POST', `${url}/files?name=a.pdf`, Buffer.from('<script>alert(1)</script>'))).status, 415);
  const up = await t('POST', `${url}/files?name=${encodeURIComponent('ünite 1.pdf')}`, PDF);
  assert.equal(up.status, 201);
  assert.equal(up.body.name, 'ünite 1.pdf');
  const at = `${url}/files/${up.body.id}`;
  assert.equal((await browser()('GET', at)).status, 401);
  const got = await (await student(url))('GET', at);
  assert.equal(got.text, PDF.toString());
  assert.equal(got.headers.get('content-type'), 'application/pdf');
  const other = await lesson(t);
  assert.equal((await (await student(other))('GET', at)).status, 401);
  assert.equal((await t('DELETE', `${url}/files/..%2F..%2Fdersler.db`)).status, 200);
});

test('oversized upload is refused', async () => {
  const t = await teacher();
  const url = await lesson(t);
  const big = Buffer.alloc(config.maxFileBytes + 1);
  PDF.copy(big);
  assert.equal((await t('POST', `${url}/files?name=a.pdf`, big)).status, 413);
});

test('shared file and page reach the room and survive a restart of the room', async () => {
  const t = await teacher();
  const url = await lesson(t);
  await t('POST', `${url}/start`);
  const { body: file } = await t('POST', `${url}/files?name=a.pdf`, PDF);
  assert.equal((await t('PUT', `${url}/share`, { file: 'yok', page: 1 })).status, 404);
  assert.equal((await t('PUT', `${url}/share`, { file: file.id, page: 0 })).status, 400);
  await t('PUT', `${url}/share`, { file: file.id, page: 4 });
  assert.equal(JSON.parse(last('setMetadata')[2]).share.page, 4);
  await t('POST', `${url}/token`, {}, { 'X-Role': 'teacher' });
  assert.equal(JSON.parse(last('ensureRoom')[2]).share.file.id, file.id);
  await t('DELETE', `${url}/files/${file.id}`);
  assert.equal(JSON.parse(last('setMetadata')[2]).share, null);
});

test('chat reaches the room, is kept for latecomers and is throttled', async () => {
  const t = await teacher();
  const url = await lesson(t);
  await t('POST', `${url}/start`);
  const s = await student(url);
  assert.equal((await s('POST', `${url}/chat`, { text: 'Merhaba' })).status, 201);
  assert.equal(last('send')[2].name, 'Ayşe');
  assert.equal((await (await student(url, 'Geç'))('GET', `${url}/chat`)).body[0].text, 'Merhaba');
  assert.equal((await browser()('GET', `${url}/chat`)).status, 401);
  const statuses = [];
  for (let i = 0; i < 12; i += 1) statuses.push((await s('POST', `${url}/chat`, { text: 'x' })).status);
  assert.ok(statuses.includes(429));
});

test('ending or abandoning a lesson closes it', async () => {
  const t = await teacher();
  const url = await lesson(t);
  await t('POST', `${url}/start`);
  await t('POST', `${url}/end`);
  assert.ok(last('closeRoom'));
  assert.equal((await t('GET', url)).body.status, 'ended');
  await t('POST', `${url}/start`);
  await t('POST', '/api/webhook', { event: 'room_finished', room: { name: url.split('/').pop() } }, { Authorization: 'ok' });
  assert.equal((await t('GET', url)).body.status, 'ended');
});
