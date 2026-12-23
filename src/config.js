import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// הסקרייפרים מפענחים תאריכים לפי אזור הזמן של התהליך, והבנקים מדווחים בשעון ישראל
process.env.TZ = 'Asia/Jerusalem';

const IL_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
});

/**
 * היום בלוח השנה בישראל (YYYY-MM-DD). חיתוך ישיר של מחרוזת ISO היה מזיז כל תנועה
 * יום אחורה, כי חצות בישראל היא 22:00 של היום הקודם ב-UTC.
 */
export function israelDay(value = new Date()) {
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? '' : IL_DAY.format(d);
}

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = path.join(ROOT, 'data');
export const OUT_DIR = path.join(ROOT, 'out');
export const DB_PATH = path.join(DATA_DIR, 'transactions.json');

/** טוען את .env לתוך process.env בלי תלות חיצונית */
export function loadEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) return false;
  for (const raw of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
  return true;
}

const bool = (v, dflt) => {
  if (v === undefined || v === '') return dflt;
  return /^(1|true|yes|כן)$/i.test(String(v).trim());
};
const int = (v, dflt) => {
  const n = Number.parseInt(String(v ?? '').trim(), 10);
  return Number.isFinite(n) ? n : dflt;
};

export function settings(env = process.env) {
  return {
    monthsBack: Math.max(1, int(env.MONTHS_BACK, 3)),
    futureMonths: Math.max(0, int(env.FUTURE_MONTHS, 1)),
    showBrowser: bool(env.SHOW_BROWSER, false),
    combineInstallments: bool(env.COMBINE_INSTALLMENTS, false),
    chromePath: (env.CHROME_PATH || '').trim() || undefined,
    timeoutMs: Math.max(10000, int(env.TIMEOUT_MS, 60000)),
  };
}

export function ensureDirs() {
  for (const d of [DATA_DIR, OUT_DIR]) fs.mkdirSync(d, { recursive: true });
}

/** תאריך תחילת המשיכה: תחילת החודש, monthsBack חודשים אחורה */
export function startDateFor(monthsBack) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(1);
  d.setMonth(d.getMonth() - (monthsBack - 1));
  return d;
}
