#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { loadEnv, settings, ensureDirs, DB_PATH, OUT_DIR, ROOT } from './config.js';
import { PROVIDERS, isConfigured, missingFields } from './providers.js';
import { load, save, recategorize } from './store.js';
import { writeReport } from './report.js';
import { exportCsv } from './export.js';
import { analyze, monthLabel } from './analyze.js';

loadEnv();

const argv = process.argv.slice(2);
const command = argv[0] ?? 'help';

function flag(name, dflt) {
  const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (i === -1) return dflt;
  const a = argv[i];
  if (a.includes('=')) return a.split('=').slice(1).join('=');
  const next = argv[i + 1];
  return next && !next.startsWith('--') ? next : true;
}

const money = (n) =>
  new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 }).format(n ?? 0);

function requireData() {
  const db = load();
  if (!db.txns.length) {
    console.error('אין עדיין נתונים. הרץ "npm run scrape" כדי למשוך, או "npm run demo" כדי לראות דוח לדוגמה.');
    process.exit(1);
  }
  return db;
}

async function main() {
  switch (command) {
    case 'scrape': {
      const { scrapeAll } = await import('./scrape.js');
      const only = flag('only');
      const months = Number(flag('months')) || undefined;
      const result = await scrapeAll({
        only: typeof only === 'string' ? only.split(',').map((s) => s.trim()) : undefined,
        monthsBack: months,
        verbose: !!flag('verbose'),
        debug: !!flag('debug'),
      });
      if (result.db?.txns.length) {
        const { file } = writeReport(result.db, { months: Number(flag('report-months')) || 6 });
        console.log(`\nדוח: ${file}`);
      }
      process.exit(result.ok ? 0 : 1);
      break;
    }

    case 'report': {
      const db = requireData();
      const { file, data, bytes } = writeReport(db, { months: Number(flag('months')) || 6 });
      console.log(`דוח נוצר: ${file}  (${Math.round(bytes / 1024)} KB)`);
      console.log(`חלון: ${data.window.at(0)} עד ${data.window.at(-1)} · ${data.transactions.length} תנועות`);
      console.log(`הוצאות ${data.kpi.currentMonthLabel}: ${money(data.kpi.currentExpenses)}`);
      break;
    }

    case 'export': {
      const db = requireData();
      const { file, count } = exportCsv(db, { month: typeof flag('month') === 'string' ? flag('month') : undefined });
      console.log(`יוצאו ${count} תנועות אל ${file}`);
      break;
    }

    case 'stats': {
      const db = requireData();
      const a = analyze(db, { months: Number(flag('months')) || 6 });
      console.log(`\nתנועות: ${db.txns.length} · חודשים: ${a.monthsCovered} · עודכן: ${db.updatedAt ?? '—'}\n`);
      console.log('חשבונות:');
      for (const acc of a.accounts) {
        const bal = acc.balance != null ? ` · יתרה ${money(acc.balance)}` : '';
        console.log(`  ${acc.providerLabel.padEnd(16)} ${acc.accountNumber}${bal}`);
      }
      console.log('\nהוצאות לפי חודש:');
      for (const m of a.byMonth) {
        console.log(`  ${m.label.padEnd(14)} ${String(money(m.expenses)).padStart(12)}  (${m.count} תנועות)`);
      }
      console.log(`\nקטגוריות — ${a.kpi.currentMonthLabel}:`);
      for (const c of a.byCategory.slice(0, 12)) {
        console.log(`  ${c.key.padEnd(22)} ${String(money(c.total)).padStart(11)}  ${(c.share * 100).toFixed(1)}%`);
      }
      console.log(`\nהוצאות קבועות שזוהו: ${a.recurring.length} · ${money(a.recurring.reduce((s, r) => s + r.monthlyAmount, 0))} לחודש`);
      for (const r of a.recurring.slice(0, 8)) {
        console.log(`  ${r.description.slice(0, 26).padEnd(28)} ${String(money(r.monthlyAmount)).padStart(11)}  (${r.months} חודשים)`);
      }
      console.log();
      break;
    }

    case 'recategorize': {
      const db = requireData();
      const changed = recategorize(db);
      save(db);
      console.log(`סווגו מחדש ${changed} תנועות.`);
      break;
    }

    case 'demo': {
      const { buildDemoDb } = await import('./demo.js');
      ensureDirs();
      const db = buildDemoDb(Number(flag('months')) || 6);
      const out = path.join(OUT_DIR, 'demo-report.html');
      const { file } = writeReport(db, { months: 6, out });
      console.log(`נתוני דמה: ${db.txns.length} תנועות`);
      console.log(`דוח לדוגמה: ${file}`);
      console.log('זהו דוח הדגמה בלבד. הנתונים האמיתיים שלך לא נגעו.');
      break;
    }

    case 'doctor': {
      console.log('\n── בדיקת הגדרות ──\n');
      const envPath = path.join(ROOT, '.env');
      console.log(`קובץ .env: ${fs.existsSync(envPath) ? 'קיים' : 'חסר — העתק מ-.env.example'}`);
      console.log(`Node: ${process.version} ${Number(process.versions.node.split('.')[0]) >= 22 ? '✓' : '✗ נדרש 22 ומעלה'}`);
      const hasPuppeteer = fs.existsSync(path.join(ROOT, 'node_modules', 'puppeteer'));
      console.log(`תלויות: ${hasPuppeteer ? 'מותקנות' : 'חסרות — הרץ npm install'}`);
      console.log('\nספקים:');
      for (const p of PROVIDERS) {
        const ok = isConfigured(p);
        console.log(`  ${ok ? '✓' : '·'} ${p.label.padEnd(18)} ${ok ? 'מוגדר' : `חסר ${missingFields(p).join(', ')}`}`);
      }
      const s = settings();
      console.log('\nהגדרות:');
      console.log(`  חודשים אחורה: ${s.monthsBack}`);
      console.log(`  חודשים קדימה (אשראי): ${s.futureMonths}`);
      console.log(`  הצגת דפדפן: ${s.showBrowser ? 'כן' : 'לא'}`);
      console.log(`  איחוד תשלומים: ${s.combineInstallments ? 'כן' : 'לא'}`);
      console.log(`  זמן המתנה: ${s.timeoutMs} מ"ש`);
      console.log(`\nבסיס נתונים: ${fs.existsSync(DB_PATH) ? `${DB_PATH} (${load().txns.length} תנועות)` : 'עדיין ריק'}`);
      console.log();
      break;
    }

    default:
      console.log(`
חשבון — משיכת הוצאות מבנק לאומי, כאל ומקס

  npm run scrape      משיכת תנועות מכל הספקים המוגדרים, ויצירת דוח
  npm run report      יצירת דוח HTML מהנתונים הקיימים
  npm run export      יצוא כל התנועות ל-CSV (נפתח באקסל)
  npm run stats       סיכום מהיר במסוף
  npm run demo        דוח לדוגמה עם נתוני דמה, בלי להתחבר לשום חשבון
  npm run doctor      בדיקת הגדרות ופרטי התחברות

דגלים שימושיים:
  node src/cli.js scrape --only leumi,cal     משיכה מספקים נבחרים בלבד
  node src/cli.js scrape --months 12          משיכה של 12 חודשים אחורה
  node src/cli.js report --months 12          דוח על 12 חודשים
  node src/cli.js export --month 2026-12      יצוא חודש אחד
  node src/cli.js recategorize                סיווג מחדש אחרי עדכון החוקים
`);
  }
}

main().catch((err) => {
  console.error(`\nשגיאה: ${err.message}`);
  if (process.env.DEBUG) console.error(err.stack);
  process.exit(1);
});
