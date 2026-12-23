import fs from 'node:fs';
import path from 'node:path';
import { OUT_DIR, ensureDirs } from './config.js';

const cell = (v) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const HEADERS = [
  ['day', 'תאריך'],
  ['description', 'תיאור'],
  ['memo', 'הערה'],
  ['category', 'קטגוריה'],
  ['providerLabel', 'מקור'],
  ['account', 'חשבון'],
  ['amount', 'סכום'],
  ['currency', 'מטבע'],
  ['originalAmount', 'סכום מקורי'],
  ['originalCurrency', 'מטבע מקורי'],
  ['status', 'סטטוס'],
  ['type', 'סוג'],
  ['installmentsText', 'תשלומים'],
  ['id', 'מזהה'],
];

/** יצוא כל התנועות ל-CSV עם BOM, כדי שאקסל בעברית יפתח אותו נכון */
export function exportCsv(db, opts = {}) {
  ensureDirs();
  const file = opts.out ?? path.join(OUT_DIR, 'transactions.csv');
  const rows = (db.txns ?? [])
    .filter((t) => (opts.month ? t.month === opts.month : true))
    .map((t) => ({
      ...t,
      installmentsText: t.installments ? `${t.installments.number}/${t.installments.total}` : '',
    }));

  const lines = [HEADERS.map(([, he]) => cell(he)).join(',')];
  for (const r of rows) lines.push(HEADERS.map(([key]) => cell(r[key])).join(','));

  fs.writeFileSync(file, `\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
  return { file, count: rows.length };
}
