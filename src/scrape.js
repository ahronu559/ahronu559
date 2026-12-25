import { createScraper } from 'israeli-bank-scrapers';
import { PROVIDERS, byKey, isConfigured, credentialsFor, missingFields } from './providers.js';
import { settings, startDateFor, ensureDirs, OUT_DIR } from './config.js';
import { load, save, merge } from './store.js';
import path from 'node:path';

const ERROR_HE = {
  INVALID_PASSWORD: 'שם המשתמש או הסיסמה שגויים. בדוק את הפרטים בקובץ .env.',
  CHANGE_PASSWORD: 'האתר דורש החלפת סיסמה. היכנס לאתר ידנית, החלף סיסמה, ועדכן את .env.',
  TIMEOUT: 'האתר לא הגיב בזמן. נסה שוב, או הגדל את TIMEOUT_MS בקובץ .env.',
  ACCOUNT_BLOCKED: 'החשבון חסום. פנה לשירות הלקוחות כדי לשחרר אותו.',
  TWO_FACTOR_RETRIEVER_MISSING: 'נדרש אימות דו-שלבי. הרץ עם SHOW_BROWSER=true והשלם את האימות ידנית.',
  GENERIC: 'שגיאה באתר הספק.',
  GENERAL_ERROR: 'שגיאה כללית.',
};

const PROGRESS_HE = {
  INITIALIZING: 'מאתחל',
  START_SCRAPING: 'מתחיל משיכה',
  LOGGING_IN: 'מתחבר',
  LOGIN_SUCCESS: 'התחברות הצליחה',
  LOGIN_FAILED: 'ההתחברות נכשלה',
  CHANGE_PASSWORD: 'נדרשת החלפת סיסמה',
  END_SCRAPING: 'סיים משיכה',
  TERMINATING: 'סוגר',
};

/** הודעה בעברית לשגיאה, עם ניחוש מושכל כשהספרייה מחזירה שגיאה כללית */
function explain(errorType, raw = '') {
  const text = String(raw);
  if (/net::ERR|ENOTFOUND|ECONNREFUSED|EAI_AGAIN|403|proxy|tunnel/i.test(text)) {
    return 'אין גישה לאתר הספק מהמחשב הזה. בדוק חיבור לאינטרנט, VPN או חומת אש.';
  }
  if (/Navigation timeout|TimeoutError|waiting for selector/i.test(text)) {
    return 'האתר לא הגיב בזמן, או ששינה את המבנה שלו. נסה שוב, או הרץ עם SHOW_BROWSER=true כדי לראות מה קורה.';
  }
  if (/Not attached to an active page|Target closed|Session closed/i.test(text)) {
    return 'הדפדפן נסגר באמצע. בדרך כלל זה נובע מכשל בטעינת האתר.';
  }
  if (/Could not find (Chrome|browser)|Failed to launch/i.test(text)) {
    return 'לא נמצא דפדפן. הרץ "npm install" שוב, או הגדר CHROME_PATH בקובץ .env.';
  }
  return ERROR_HE[errorType] ?? ERROR_HE.GENERAL_ERROR;
}

const money = (n) =>
  new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 }).format(n);

/** משיכה מספק יחיד. לא זורקת – מחזירה תוצאה גם בכישלון. */
export async function scrapeProvider(provider, opts) {
  const cfg = settings();
  const startDate = startDateFor(opts.monthsBack ?? cfg.monthsBack);

  const scraperOptions = {
    companyId: provider.company,
    startDate,
    combineInstallments: cfg.combineInstallments,
    showBrowser: cfg.showBrowser,
    futureMonthsToScrape: provider.kind === 'card' ? cfg.futureMonths : undefined,
    defaultTimeout: cfg.timeoutMs,
    timeout: cfg.timeoutMs,
    navigationRetryCount: 2,
    verbose: !!opts.verbose,
    // ארגז החול של הדפדפן נשאר פעיל. מבטלים רק ב-root על לינוקס, שם הוא לא יכול לרוץ
    args: process.platform === 'linux' && process.getuid?.() === 0 ? ['--no-sandbox', '--disable-dev-shm-usage'] : [],
  };
  if (cfg.chromePath) scraperOptions.executablePath = cfg.chromePath;
  // צילום מסך בכישלון רק כשמבקשים במפורש: כשהדף כבר נסגר, הניסיון עצמו
  // נכשל ומסתיר את השגיאה האמיתית.
  if (opts.debug) scraperOptions.storeFailureScreenShotPath = path.join(OUT_DIR, `failure-${provider.key}.png`);

  const started = Date.now();
  process.stdout.write(`\n▸ ${provider.label}\n`);

  try {
    const scraper = createScraper(scraperOptions);
    scraper.onProgress((_companyId, payload) => {
      const label = PROGRESS_HE[payload.type] ?? payload.type;
      process.stdout.write(`   · ${label}\n`);
    });

    const result = await scraper.scrape(credentialsFor(provider));
    const seconds = ((Date.now() - started) / 1000).toFixed(1);

    if (!result.success) {
      const hint = explain(result.errorType, result.errorMessage);
      process.stdout.write(`   ✗ נכשל אחרי ${seconds} שניות – ${hint}\n`);
      if (result.errorMessage) process.stdout.write(`     פירוט: ${result.errorMessage}\n`);
      return { provider, ok: false, errorType: result.errorType, message: hint, raw: result.errorMessage };
    }

    const accounts = result.accounts ?? [];
    const txnCount = accounts.reduce((sum, a) => sum + (a.txns?.length ?? 0), 0);
    process.stdout.write(
      `   ✓ ${accounts.length} חשבונות, ${txnCount} תנועות, ${seconds} שניות\n`,
    );
    for (const a of accounts) {
      const bal = a.balance != null ? ` · יתרה ${money(a.balance)}` : '';
      process.stdout.write(`     ${a.accountNumber}: ${a.txns?.length ?? 0} תנועות${bal}\n`);
    }
    return { provider, ok: true, accounts, futureDebits: result.futureDebits ?? [] };
  } catch (err) {
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    process.stdout.write(`   ✗ קרסה אחרי ${seconds} שניות – ${explain('EXCEPTION', err.message)}\n`);
    process.stdout.write(`     פירוט: ${err.message}\n`);
    return { provider, ok: false, errorType: 'EXCEPTION', message: err.message };
  }
}

/** משיכה מכל הספקים המוגדרים ושמירה לבסיס הנתונים */
export async function scrapeAll(opts = {}) {
  ensureDirs();

  const requested = opts.only?.length
    ? opts.only.map((k) => byKey[k]).filter(Boolean)
    : PROVIDERS;

  const ready = requested.filter((p) => isConfigured(p));
  const skipped = requested.filter((p) => !isConfigured(p));

  if (opts.only?.length) {
    const unknown = opts.only.filter((k) => !byKey[k]);
    if (unknown.length) console.warn(`ספקים לא מוכרים: ${unknown.join(', ')}`);
  }

  if (!ready.length) {
    console.error('\nאין אף ספק עם פרטי התחברות מלאים.');
    for (const p of skipped) console.error(`  ${p.label}: חסר ${missingFields(p).join(', ')}`);
    console.error('\nהעתק את .env.example ל-.env ומלא את הפרטים.');
    return { ok: false, results: [] };
  }

  for (const p of skipped) {
    process.stdout.write(`\n▸ ${p.label} – מדלג (חסר ${missingFields(p).join(', ')})\n`);
  }

  const db = load();
  const results = [];
  let totalAdded = 0;
  let totalUpdated = 0;

  // ברצף ולא במקביל: כל סקרייפר פותח דפדפן, ובמקביל זה מועד לתקלות ולחסימות.
  for (const provider of ready) {
    const result = await scrapeProvider(provider, opts);
    results.push(result);
    if (result.ok) {
      const { added, updated, removed } = merge(db, provider.key, provider.label, result.accounts);
      totalAdded += added;
      totalUpdated += updated;
      process.stdout.write(`     נוספו ${added}, עודכנו ${updated}${removed ? `, הוסרו ${removed} ממתינות שהוחלפו` : ''}\n`);
    }
  }

  save(db);

  const failed = results.filter((r) => !r.ok);
  process.stdout.write(
    `\n── סיכום ──\nנוספו ${totalAdded} תנועות חדשות, עודכנו ${totalUpdated}.\nסך הכול בבסיס הנתונים: ${db.txns.length} תנועות.\n`,
  );
  if (failed.length) {
    process.stdout.write(`נכשלו ${failed.length} ספקים: ${failed.map((f) => f.provider.label).join(', ')}\n`);
  }

  return { ok: failed.length === 0, results, db, added: totalAdded, updated: totalUpdated };
}
