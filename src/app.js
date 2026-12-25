// אפליקציה מקומית: מסך בדפדפן להזנת פרטי גישה, משיכה וצפייה בדוח.
// השרת מאזין רק ל-127.0.0.1, וכל בקשה חייבת לשאת מפתח אקראי שנוצר בכל הפעלה,
// כך שאתר אחר שפתוח בדפדפן לא יכול לקרוא נתונים או להפעיל משיכה.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { ROOT, OUT_DIR, DB_PATH, israelDay } from './config.js';
import { PROVIDERS } from './providers.js';

const FIELD_ENVS = new Set(PROVIDERS.flatMap((p) => p.fields.map((f) => f.env)));

// ---------- קובץ .env ----------

/** קריאת ערכים מתוך טקסט של .env, באותם כללים כמו loadEnv */
export function parseEnv(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const eq = line.indexOf('=');
    if (!line || line.startsWith('#') || eq === -1) continue;
    let value = line.slice(eq + 1).trim();
    if (value.length > 1 && /^(".*"|'.*')$/.test(value)) value = value.slice(1, -1);
    out[line.slice(0, eq).trim()] = value;
  }
  return out;
}

/**
 * עדכון ערכים בטקסט של .env בלי לגעת בשאר השורות.
 * הערך תמיד עטוף במירכאות, כדי שסיסמה שמתחילה ונגמרת במירכאות תישמר כמו שהיא.
 */
export function updateEnv(text, changes) {
  const lines = text ? text.replace(/\r?\n$/, '').split(/\r?\n/) : [];
  for (const [key, value] of Object.entries(changes)) {
    const line = `${key}="${value}"`;
    const i = lines.findIndex((l) => l.trim().startsWith(`${key}=`));
    if (i === -1) lines.push(line);
    else lines[i] = line;
  }
  return `${lines.join('\n')}\n`;
}

// ---------- השרת ----------

export function createApp({
  envPath = path.join(ROOT, '.env'),
  outDir = OUT_DIR,
  dbPath = DB_PATH,
  cli = path.join(ROOT, 'src', 'cli.js'),
  token = crypto.randomBytes(24).toString('hex'),
} = {}) {
  const page = fs.readFileSync(path.join(ROOT, 'src', 'app.html'), 'utf8');
  const job = { running: false, log: '', exitCode: null, kind: null };
  let child = null;

  const readEnv = () => (fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '');

  function state() {
    const env = parseEnv(readEnv());
    const report = path.join(outDir, 'report.html');
    return {
      // לעולם לא מחזירים ערכים שמורים, רק אם השדה מלא
      providers: PROVIDERS.map((p) => ({
        key: p.key,
        label: p.label,
        fields: p.fields.map((f) => ({ env: f.env, label: f.label, secret: f.secret, filled: !!env[f.env] })),
        ready: p.fields.every((f) => !!env[f.env]),
      })),
      report: fs.existsSync(report) && fs.existsSync(dbPath)
        ? { updatedAt: fs.statSync(report).mtime.toISOString(), day: israelDay(fs.statSync(report).mtime) }
        : null,
      job,
    };
  }

  function run(kind, args, extraEnv = {}) {
    const env = { ...process.env, ...extraEnv };
    for (const key of FIELD_ENVS) delete env[key]; // פרטי הגישה נקראים תמיד מהקובץ העדכני
    Object.assign(job, { running: true, log: '', exitCode: null, kind });
    child = spawn(process.execPath, [cli, ...args], { cwd: ROOT, env, windowsHide: true });
    const append = (chunk) => { job.log = (job.log + chunk).slice(-60000); };
    child.stdout.setEncoding('utf8').on('data', append);
    child.stderr.setEncoding('utf8').on('data', append);
    const finish = (code) => { job.running = false; job.exitCode = code; child = null; };
    child.on('error', (err) => { append(`\nשגיאה: ${err.message}\n`); finish(1); });
    child.on('close', finish);
  }

  const actions = {
    save(body) {
      const changes = {};
      for (const [key, value] of Object.entries(body.values ?? {})) {
        if (!FIELD_ENVS.has(key) || typeof value !== 'string') return [400, { error: 'שדה לא מוכר' }];
        if (/[\r\n\0]/.test(value)) return [400, { error: 'הערך מכיל תו לא חוקי' }];
        if (value.trim()) changes[key] = value.trim(); // שדה ריק = להשאיר את מה ששמור
      }
      const base = readEnv() || (fs.existsSync(path.join(ROOT, '.env.example'))
        ? fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8') : '');
      fs.writeFileSync(envPath, updateEnv(base, changes), { encoding: 'utf8', mode: 0o600 });
      return [200, state()];
    },
    clear(body) {
      const provider = PROVIDERS.find((p) => p.key === body.provider);
      if (!provider) return [400, { error: 'ספק לא מוכר' }];
      const empty = Object.fromEntries(provider.fields.map((f) => [f.env, '']));
      if (readEnv()) fs.writeFileSync(envPath, updateEnv(readEnv(), empty), { encoding: 'utf8', mode: 0o600 });
      return [200, state()];
    },
    scrape(body) {
      if (job.running) return [409, { error: 'משיכה כבר רצה' }];
      const months = [3, 6, 12].includes(body.months) ? body.months : 6;
      run('scrape', ['scrape', '--months', String(months), '--report-months', String(months)],
        { SHOW_BROWSER: body.showBrowser ? 'true' : 'false' });
      return [200, state()];
    },
    demo() {
      if (job.running) return [409, { error: 'משיכה כבר רצה' }];
      run('demo', ['demo']);
      return [200, state()];
    },
    stop() {
      child?.kill();
      return [200, state()];
    },
  };

  const tokenOk = (given) => {
    const a = Buffer.from(String(given ?? ''));
    const b = Buffer.from(token);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  const server = http.createServer(async (req, res) => {
    const send = (status, body, type = 'application/json; charset=utf-8') => {
      res.writeHead(status, {
        'content-type': type,
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
      });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    try {
      // בדיקת Host חוסמת אתר זר שמפנה את הדומיין שלו ל-127.0.0.1
      if (req.headers.host !== `127.0.0.1:${server.address().port}`) return send(403, { error: 'forbidden' });
      const url = new URL(req.url, 'http://127.0.0.1');
      if (!tokenOk(req.headers['x-token'] ?? url.searchParams.get('t'))) return send(403, { error: 'forbidden' });

      if (req.method === 'GET') {
        if (url.pathname === '/') return send(200, page, 'text/html; charset=utf-8');
        if (url.pathname === '/api/state') return send(200, state());
        const file = { '/report': 'report.html', '/demo': 'demo-report.html' }[url.pathname];
        if (file && fs.existsSync(path.join(outDir, file))) {
          return send(200, fs.readFileSync(path.join(outDir, file), 'utf8'), 'text/html; charset=utf-8');
        }
        return send(404, { error: 'not found' });
      }

      const action = req.method === 'POST' && url.pathname.startsWith('/api/')
        ? Object.hasOwn(actions, url.pathname.slice(5)) && actions[url.pathname.slice(5)] : null;
      if (!action) return send(404, { error: 'not found' });
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 20000) return send(413, { error: 'too large' });
      }
      const [status, body] = action(raw ? JSON.parse(raw) : {});
      return send(status, body);
    } catch (err) {
      return send(500, { error: err.message });
    }
  });

  return { server, token, job };
}
