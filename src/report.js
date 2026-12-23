import fs from 'node:fs';
import path from 'node:path';
import { OUT_DIR, ROOT, ensureDirs } from './config.js';
import { analyze } from './analyze.js';

const TEMPLATE = path.join(ROOT, 'src', 'template.html');

/** הזרקת JSON בבטחה לתוך תג script – חוסם סגירת תג מוקדמת */
function safeJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function renderReport(db, opts = {}) {
  const data = analyze(db, opts);
  const template = fs.readFileSync(TEMPLATE, 'utf8');
  if (!template.includes('__DATA__')) throw new Error('התבנית פגומה: חסר הסימן __DATA__');
  return { html: template.replace('__DATA__', safeJson(data)), data };
}

export function writeReport(db, opts = {}) {
  ensureDirs();
  const { html, data } = renderReport(db, opts);
  const file = opts.out ?? path.join(OUT_DIR, 'report.html');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html, 'utf8');
  return { file, data, bytes: Buffer.byteLength(html) };
}
