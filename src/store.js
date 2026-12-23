import fs from 'node:fs';
import crypto from 'node:crypto';
import { DB_PATH, DATA_DIR, israelDay } from './config.js';
import { byKey } from './providers.js';
import { categorize, merchantKey, normalize } from './categorize.js';

const VERSION = 1;

const emptyDb = () => ({ version: VERSION, updatedAt: null, accounts: {}, txns: [] });

export function load() {
  try {
    if (!fs.existsSync(DB_PATH)) return emptyDb();
    const db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    return { ...emptyDb(), ...db };
  } catch (err) {
    const backup = `${DB_PATH}.corrupt-${Date.now()}`;
    fs.renameSync(DB_PATH, backup);
    console.warn(`קובץ הנתונים היה פגום. גיבוי נשמר ב-${backup} והתחלנו מחדש.`);
    return emptyDb();
  }
}

export function save(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  db.version = VERSION;
  db.updatedAt = new Date().toISOString();
  db.txns.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const tmp = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_PATH); // כתיבה אטומית – לא משאירים קובץ חצי כתוב
  return db;
}

const dayOf = (iso) => (iso ? israelDay(iso) : '');
const isBank = (providerKey) => byKey[providerKey]?.kind === 'bank';
const hasIdentifier = (txn) => txn.identifier != null && txn.identifier !== '';

/**
 * מפתח ייחודי לתנועה. מזהה מהבנק (אסמכתא) הוא החזק ביותר; כשאין,
 * נופלים לשילוב של ספק + חשבון + יום + סכום + תיאור.
 */
export function txnId(providerKey, accountNumber, txn) {
  const parts = [
    providerKey,
    accountNumber,
    dayOf(txn.date),
    Number(txn.chargedAmount).toFixed(2),
    normalize(txn.description),
    txn.identifier != null && txn.identifier !== '' ? String(txn.identifier) : '',
    txn.installments ? `${txn.installments.number}/${txn.installments.total}` : '',
  ];
  return crypto.createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 16);
}

/** המרת תנועה גולמית מהסקרייפר לרשומה שלנו */
export function toRecord(providerKey, providerLabel, account, txn) {
  const description = String(txn.description ?? '').trim();
  const memo = String(txn.memo ?? '').trim();
  return {
    id: txnId(providerKey, account.accountNumber, txn),
    provider: providerKey,
    providerLabel,
    account: account.accountNumber,
    date: txn.date,
    day: dayOf(txn.date),
    month: dayOf(txn.date).slice(0, 7),
    processedDate: txn.processedDate ?? null,
    description,
    memo,
    merchant: merchantKey(description),
    amount: Number(txn.chargedAmount),
    currency: txn.chargedCurrency || 'ILS',
    originalAmount: Number(txn.originalAmount),
    originalCurrency: txn.originalCurrency || 'ILS',
    type: txn.type,
    status: txn.status,
    installments: txn.installments ?? null,
    category: categorize(description, memo, { bank: isBank(providerKey) }),
    scrapedAt: new Date().toISOString(),
  };
}

/**
 * מיזוג תוצאות משיכה לתוך בסיס הנתונים.
 * תנועה שכבר קיימת מתעדכנת ולא מוכפלת.
 * תנועה ממתינה שלא חזרה במשיכה הנוכחית נמחקת: היא בוצעה (ואז הגיעה מחדש עם
 * מזהה, ולפעמים סכום, שונים) או בוטלה. בלי זה היא הייתה נספרת פעמיים.
 * קטגוריה שהמשתמש שינה ידנית נשמרת.
 */
export function merge(db, providerKey, providerLabel, accounts) {
  const index = new Map(db.txns.map((t) => [t.id, t]));
  let added = 0;
  let updated = 0;
  let removed = 0;

  for (const account of accounts ?? []) {
    db.accounts[`${providerKey}:${account.accountNumber}`] = {
      provider: providerKey,
      providerLabel,
      accountNumber: account.accountNumber,
      balance: account.balance ?? null,
      balanceDate: account.balanceDate ?? null,
      currency: account.currency ?? 'ILS',
      cardType: account.cardType ?? null,
      lastSeen: new Date().toISOString(),
    };

    const seen = new Set();
    const repeats = new Map();
    for (const txn of account.txns ?? []) {
      const record = toRecord(providerKey, providerLabel, account, txn);
      // שתי עסקאות זהות באותו יום בלי מזהה (שתי נסיעות באוטובוס) הן שתי הוצאות
      if (!hasIdentifier(txn)) {
        const n = (repeats.get(record.id) ?? 0) + 1;
        repeats.set(record.id, n);
        if (n > 1) record.id = `${record.id}-${n}`;
      }
      seen.add(record.id);
      const existing = index.get(record.id);
      if (!existing) {
        index.set(record.id, record);
        db.txns.push(record);
        added += 1;
        continue;
      }
      const changed = existing.status !== record.status || existing.amount !== record.amount;
      Object.assign(existing, record, {
        category: existing.categoryLocked ? existing.category : record.category,
        categoryLocked: existing.categoryLocked ?? false,
        firstSeenAt: existing.firstSeenAt ?? existing.scrapedAt,
      });
      if (changed) updated += 1;
    }

    const before = db.txns.length;
    db.txns = db.txns.filter((t) => !(
      t.provider === providerKey && t.account === account.accountNumber
      && t.status === 'pending' && !seen.has(t.id)
    ));
    removed += before - db.txns.length;
  }

  return { added, updated, removed };
}

/** סיווג מחדש של כל התנועות לפי החוקים הנוכחיים */
export function recategorize(db) {
  let changed = 0;
  for (const t of db.txns) {
    if (t.categoryLocked) continue;
    const next = categorize(t.description, t.memo, { bank: isBank(t.provider) });
    if (next !== t.category) {
      t.category = next;
      changed += 1;
    }
  }
  return changed;
}
