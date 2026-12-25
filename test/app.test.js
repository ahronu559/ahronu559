import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createApp, parseEnv, updateEnv } from '../src/app.js';

async function withApp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hoshvon-'));
  const envPath = path.join(dir, '.env');
  const app = createApp({ envPath, outDir: dir, dbPath: path.join(dir, 'db.json') });
  await new Promise((r) => { app.server.listen(0, '127.0.0.1', r); });
  const { port } = app.server.address();
  const call = (method, url, { token = app.token, host = `127.0.0.1:${port}`, body } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { host, 'x-token': token } }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; }).on('end', () => resolve({ status: res.statusCode, text }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
  try { await fn({ call, envPath }); } finally { app.server.close(); fs.rmSync(dir, { recursive: true }); }
}

test('סיסמה עם תווים מיוחדים נשמרת ונקראת בדיוק כמו שהוקלדה', () => {
  for (const value of ['a#b=c', '"quoted"', "it's", 'סיסמה $HOME %PATH%', '\\n\\', '"', 'a"b']) {
    assert.equal(parseEnv(updateEnv('X=1\n', { P: value })).P, value);
  }
});

test('עדכון .env שומר על שאר השורות ולא מכפיל מפתחות', () => {
  const out = updateEnv('# הערה\nA=1\nB=2\n', { A: 'new' });
  assert.equal(out, '# הערה\nA="new"\nB=2\n');
});

test('בלי מפתח או עם Host זר אין גישה', () => withApp(async ({ call, envPath }) => {
  assert.equal((await call('GET', '/', { token: 'wrong' })).status, 403);
  assert.equal((await call('GET', '/api/state', { host: 'evil.example' })).status, 403);
  assert.equal((await call('POST', '/api/save', { token: '', body: { values: { LEUMI_PASSWORD: 'x' } } })).status, 403);
  assert.equal(fs.existsSync(envPath), false);
  assert.equal((await call('GET', '/')).status, 200);
  assert.equal((await call('POST', '/api/constructor', { body: {} })).status, 404);
}));

test('שמירה לא מחזירה ערכים, ושדה ריק לא מוחק ערך קיים', () => withApp(async ({ call, envPath }) => {
  const saved = await call('POST', '/api/save', { body: { values: { LEUMI_USERNAME: 'dan', LEUMI_PASSWORD: 'S3cret-x' } } });
  assert.equal(saved.status, 200);
  assert.ok(!saved.text.includes('S3cret-x') && !saved.text.includes('"dan"'));
  await call('POST', '/api/save', { body: { values: { LEUMI_PASSWORD: '' } } });
  assert.equal(parseEnv(fs.readFileSync(envPath, 'utf8')).LEUMI_PASSWORD, 'S3cret-x');
  if (process.platform !== 'win32') assert.equal(fs.statSync(envPath).mode & 0o777, 0o600);

  await call('POST', '/api/clear', { body: { provider: 'leumi' } });
  assert.ok(!fs.readFileSync(envPath, 'utf8').includes('S3cret-x'));
}));

test('אי אפשר לכתוב ל-.env מפתח זר או שורה נוספת', () => withApp(async ({ call, envPath }) => {
  assert.equal((await call('POST', '/api/save', { body: { values: { NODE_OPTIONS: '--x' } } })).status, 400);
  assert.equal((await call('POST', '/api/save', { body: { values: { LEUMI_USERNAME: 'a\nCHROME_PATH=/evil' } } })).status, 400);
  assert.equal(fs.existsSync(envPath), false);
}));
