import { test } from 'node:test';
import assert from 'node:assert/strict';
import { merge, txnId, toRecord } from '../src/store.js';
import { analyze, findRecurring, monthLabel } from '../src/analyze.js';
import { buildDemoDb } from '../src/demo.js';

const emptyDb = () => ({ version: 1, updatedAt: null, accounts: {}, txns: [] });

const txn = (over = {}) => ({
  type: 'normal',
  date: '2026-12-01T00:00:00.000Z',
  processedDate: '2026-12-01T00:00:00.000Z',
  originalAmount: -100,
  originalCurrency: 'ILS',
  chargedAmount: -100,
  chargedCurrency: 'ILS',
  description: 'שופרסל דיל',
  status: 'completed',
  ...over,
});

test('משיכה חוזרת של אותם נתונים לא מכפילה תנועות', () => {
  const db = emptyDb();
  const accounts = [{ accountNumber: '111', txns: [txn(), txn({ description: 'ארומה', chargedAmount: -32 })] }];
  assert.deepEqual(merge(db, 'leumi', 'בנק לאומי', accounts), { added: 2, updated: 0, removed: 0 });
  assert.deepEqual(merge(db, 'leumi', 'בנק לאומי', accounts), { added: 0, updated: 0, removed: 0 });
  assert.equal(db.txns.length, 2);
});

test('תנועה ממתינה שהופכת לבוצעה מתעדכנת במקום להתווסף', () => {
  const db = emptyDb();
  merge(db, 'cal', 'כאל', [{ accountNumber: '222', txns: [txn({ status: 'pending' })] }]);
  const r = merge(db, 'cal', 'כאל', [{ accountNumber: '222', txns: [txn({ status: 'completed' })] }]);
  assert.equal(db.txns.length, 1);
  assert.equal(r.updated, 1);
  assert.equal(db.txns[0].status, 'completed');
});

test('אותה עסקה בשני ספקים נספרת פעמיים, כי אלה שני חיובים', () => {
  const db = emptyDb();
  merge(db, 'cal', 'כאל', [{ accountNumber: '222', txns: [txn()] }]);
  merge(db, 'max', 'מקס', [{ accountNumber: '333', txns: [txn()] }]);
  assert.equal(db.txns.length, 2);
});

test('תשלומים שונים של אותה עסקה הם תנועות נפרדות', () => {
  const a = txn({ identifier: 5, installments: { number: 1, total: 6 }, chargedAmount: -600 });
  const b = txn({ identifier: 5, installments: { number: 2, total: 6 }, chargedAmount: -600 });
  assert.notEqual(txnId('cal', '1', a), txnId('cal', '1', b));
});

test('סיווג נקבע אוטומטית בהמרה לרשומה', () => {
  const rec = toRecord('leumi', 'בנק לאומי', { accountNumber: '111' }, txn());
  assert.equal(rec.category, 'סופרמרקט ומכולת');
  assert.equal(rec.month, '2026-12');
  assert.equal(rec.amount, -100);
});

test('העברות וחיובי כרטיס לא נספרים כהוצאה, כדי לא לספור פעמיים', () => {
  const db = emptyDb();
  merge(db, 'leumi', 'בנק לאומי', [{ accountNumber: '111', txns: [
    txn({ description: 'שופרסל דיל', chargedAmount: -100 }),
    txn({ description: 'כרטיסי אשראי לאומי', chargedAmount: -5000, identifier: 'c1' }),
    txn({ description: 'משיכת מזומן כספומט', chargedAmount: -400, identifier: 'c2' }),
  ] }]);
  const a = analyze(db, { months: 1 });
  assert.equal(a.kpi.currentExpenses, 100);
  const withAll = analyze(db, { months: 1, includeTransfers: true });
  assert.equal(withAll.kpi.currentExpenses, 5500);
});

test('הוצאה קבועה מזוהה רק אחרי שלושה חודשים בסכום דומה', () => {
  const mk = (month, amount) => ({
    merchant: 'netflix', description: 'NETFLIX', category: 'תקשורת ומנויים',
    providerLabel: 'מקס', month: `2026-${month}`, day: `2026-${month}-05`,
    date: `2026-${month}-05T00:00:00.000Z`, amount,
  });
  assert.equal(findRecurring([mk('10', -54.9), mk('11', -54.9)]).length, 0);
  const found = findRecurring([mk('10', -54.9), mk('11', -54.9), mk('12', -54.9)]);
  assert.equal(found.length, 1);
  assert.equal(Math.round(found[0].monthlyAmount), 55);
  // סכום שמשתנה מאוד אינו הוצאה קבועה
  assert.equal(findRecurring([mk('10', -20), mk('11', -200), mk('12', -90)]).length, 0);
});

test('הניתוח המלא רץ על נתוני דמה ומחזיר מבנה שלם', () => {
  const db = buildDemoDb(6);
  const a = analyze(db, { months: 6 });
  assert.equal(a.window.length, 6);
  assert.ok(a.kpi.currentExpenses > 0);
  assert.ok(a.byCategory.length > 3);
  assert.ok(a.byProvider.length === 3);
  assert.ok(a.recurring.length > 0);
  assert.equal(a.transactions.length, db.txns.length);
  // סכום הקטגוריות שווה לסך ההוצאות של החודש
  const sum = a.byCategory.reduce((s, c) => s + c.total, 0);
  assert.ok(Math.abs(sum - a.kpi.currentExpenses) < 0.01);
  // סכום הפילוח לפי מקור שווה גם הוא
  const sumProv = a.byProvider.reduce((s, p) => s + p.total, 0);
  assert.ok(Math.abs(sumProv - a.kpi.currentExpenses) < 0.01);
});

test('שמות חודשים בעברית', () => {
  assert.equal(monthLabel('2026-12'), 'דצמבר 2026');
  assert.equal(monthLabel('2026-01'), 'ינואר 2026');
});

test('חצות בשעון ישראל נשאר באותו יום ובאותו חודש', () => {
  const winter = toRecord('leumi', 'x', { accountNumber: '1' }, txn({ date: '2026-11-30T22:00:00.000Z' }));
  assert.equal(winter.day, '2026-12-01');
  assert.equal(winter.month, '2026-12');
  const summer = toRecord('leumi', 'x', { accountNumber: '1' }, txn({ date: '2026-06-30T21:00:00.000Z' }));
  assert.equal(summer.day, '2026-07-01');
});

test('ממתינה שחוזרת כבוצעה עם מזהה וסכום חדשים לא נספרת פעמיים', () => {
  const db = emptyDb();
  merge(db, 'cal', 'כאל', [{ accountNumber: '2', txns: [txn({ status: 'pending' })] }]);
  const r = merge(db, 'cal', 'כאל', [{ accountNumber: '2', txns: [txn({ identifier: 'A1', chargedAmount: -103 })] }]);
  assert.equal(r.removed, 1);
  assert.deepEqual(db.txns.map((t) => t.amount), [-103]);
});

test('משיכה מכרטיס אחד לא מוחקת ממתינות של כרטיס אחר', () => {
  const db = emptyDb();
  merge(db, 'cal', 'כאל', [{ accountNumber: '2', txns: [txn({ status: 'pending' })] }]);
  merge(db, 'cal', 'כאל', [{ accountNumber: '3', txns: [] }]);
  merge(db, 'max', 'מקס', [{ accountNumber: '2', txns: [] }]);
  assert.equal(db.txns.length, 1);
});

test('שתי עסקאות זהות בלי מזהה הן שתי הוצאות, גם אחרי משיכה חוזרת', () => {
  const db = emptyDb();
  const accounts = [{ accountNumber: '2', txns: [txn({ chargedAmount: -8 }), txn({ chargedAmount: -8 })] }];
  merge(db, 'max', 'מקס', accounts);
  merge(db, 'max', 'מקס', accounts);
  assert.equal(db.txns.length, 2);
});

test('תשלום עתידי לא הופך לחודש הנוכחי ולא נכנס לסיכום', () => {
  const db = emptyDb();
  merge(db, 'cal', 'כאל', [{ accountNumber: '2', txns: [
    txn({ identifier: 1 }),
    txn({ identifier: 2, date: '2027-01-13T22:00:00.000Z', chargedAmount: -600, installments: { number: 4, total: 6 } }),
  ] }]);
  const a = analyze(db, { today: '2026-12-23' });
  assert.equal(a.kpi.currentMonth, '2026-12');
  assert.equal(a.kpi.currentExpenses, 100);
  assert.equal(a.futureCount, 1);
  assert.equal(a.transactions.length, 2);
});

test('חיוב כרטיס בדף הבנק מזוהה, ואותו שם בדף הכרטיס לא', () => {
  const cat = (provider, description) => toRecord(provider, 'x', { accountNumber: '1' }, txn({ description })).category;
  for (const d of ['כאל', 'מקס', 'לאומי ויזה', 'מקס איט פיננסים', 'חיוב לכרטיס ויזה 1234']) {
    assert.equal(cat('leumi', d), 'חיוב כרטיס אשראי', d);
  }
  assert.notEqual(cat('leumi', 'מיכאל כהן'), 'חיוב כרטיס אשראי');
  assert.equal(cat('leumi', 'מקס סטוק חיפה'), 'בית, חשמל וריהוט');
  assert.equal(cat('cal', 'מקס סטוק חיפה'), 'בית, חשמל וריהוט');
});

test('הדוח מראה איזה כרטיס חויב, ומסמן נתוני דמה', () => {
  const db = emptyDb();
  merge(db, 'cal', 'כאל', [{ accountNumber: '4417', txns: [txn({ description: 'הראל ביטוח' })] }]);
  merge(db, 'cal', 'כאל', [{ accountNumber: '9902', txns: [txn({ description: 'הראל ביטוח' })] }]);
  merge(db, 'leumi', 'בנק לאומי', [{ accountNumber: '800-123456/78', txns: [txn()] }]);
  const a = analyze(db, { today: '2026-12-23' });
  assert.deepEqual(a.transactions.map((t) => t.provider).sort(), ['בנק לאומי', 'כאל 4417', 'כאל 9902']);
  assert.equal(a.demo, false);
  assert.equal(analyze(buildDemoDb(3)).demo, true);
});
