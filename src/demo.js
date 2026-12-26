// מחולל נתוני דמה – כדי לראות איך הדוח נראה לפני שמחברים חשבון אמיתי.
// לא נוגע בנתונים האמיתיים: כותב לקובץ נפרד.

import { merge } from './store.js';

const MERCHANTS = [
  ['שופרסל דיל רמת גן', 180, 520, 9, 'leumi'],
  ['רמי לוי שיווק השקמה', 220, 640, 4, 'leumi'],
  ['יוחננוף', 90, 310, 3, 'cal'],
  ['ארומה אספרסו בר', 18, 54, 11, 'cal'],
  ['קפה לנדוור', 42, 120, 4, 'cal'],
  ['WOLT', 55, 190, 8, 'max'],
  ['מקדונלדס', 38, 95, 3, 'max'],
  ['פז יעלים', 180, 340, 4, 'max'],
  ['סונול', 150, 320, 2, 'cal'],
  ['פנגו חניה', 8, 35, 12, 'cal'],
  ['רכבת ישראל', 16, 64, 5, 'max'],
  ['סופר פארם', 45, 210, 5, 'cal'],
  ['בית מרקחת כללית', 30, 120, 2, 'max'],
  ['איקאה ישראל', 120, 890, 1, 'max'],
  ['KSP', 150, 1200, 1, 'cal'],
  ['קסטרו', 90, 380, 2, 'cal'],
  ['סטימצקי', 40, 150, 2, 'max'],
  ['חדר כושר הולמס פלייס', 249, 249, 1, 'cal'],
  ['NETFLIX.COM', 54.9, 54.9, 1, 'max'],
  ['SPOTIFY', 21.9, 21.9, 1, 'max'],
  ['סלקום ישראל בעמ', 119, 119, 1, 'leumi'],
  ['בזק בינלאומי', 99, 99, 1, 'leumi'],
  ['חברת החשמל לישראל', 380, 760, 1, 'leumi'],
  ['ארנונה עיריית חיפה', 540, 540, 1, 'leumi'],
  ['מי שבע תאגיד מים', 120, 260, 1, 'leumi'],
  ['הראל חברה לביטוח', 310, 310, 1, 'leumi'],
  ['ביטוח לאומי', 215, 215, 1, 'leumi'],
  ['גן ילדים שמש', 1450, 1450, 1, 'leumi'],
  ['יס פלאנט', 45, 140, 1, 'max'],
  ['וטרינר ד"ר כהן', 180, 420, 1, 'cal'],
];

const FIXED = [
  ['משכורת', 14800, 'leumi'],
  ['החזר הלוואה 48213', -1870, 'leumi'],
  ['קרן השתלמות אלטשולר', -950, 'leumi'],
  ['עמלת שורה', -12.4, 'leumi'],
];

// מחולל פסאודו-אקראי עם זרע קבוע, כדי שההדגמה תהיה זהה בכל הרצה
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const ACCOUNTS = {
  leumi: { label: 'בנק לאומי', account: '12-345-6789', balance: 8420.33 },
  cal: { label: 'כאל', account: '****4417', balance: null },
  max: { label: 'מקס', account: '****8823', balance: null },
};

export function buildDemoDb(monthsBack = 6) {
  const rand = rng(20261223);
  const db = { demo: true, version: 1, updatedAt: null, accounts: {}, txns: [] };
  const today = new Date();

  const perProvider = { leumi: [], cal: [], max: [] };

  for (let back = monthsBack - 1; back >= 0; back -= 1) {
    const base = new Date(today.getFullYear(), today.getMonth() - back, 1);
    const year = base.getFullYear();
    const month = base.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const lastDay = back === 0 ? today.getDate() : daysInMonth;
    // עונתיות קלה, כדי שהגרף החודשי לא ייצא שטוח
    const seasonal = 0.88 + rand() * 0.3;

    for (const [name, min, max, timesPerMonth, provider] of MERCHANTS) {
      const times = Math.max(0, Math.round(timesPerMonth * seasonal * (0.7 + rand() * 0.6)));
      for (let i = 0; i < times; i += 1) {
        const day = 1 + Math.floor(rand() * lastDay);
        if (day > lastDay) continue;
        const amount = -(min + rand() * (max - min));
        const date = new Date(Date.UTC(year, month, day)).toISOString();
        perProvider[provider].push({
          type: 'normal',
          identifier: Math.floor(rand() * 1e9),
          date,
          processedDate: date,
          originalAmount: Number(amount.toFixed(2)),
          originalCurrency: 'ILS',
          chargedAmount: Number(amount.toFixed(2)),
          chargedCurrency: 'ILS',
          description: name,
          status: back === 0 && day > lastDay - 3 ? 'pending' : 'completed',
        });
      }
    }

    for (const [name, amount, provider] of FIXED) {
      const day = name === 'משכורת' ? Math.min(10, lastDay) : Math.min(2, lastDay);
      const date = new Date(Date.UTC(year, month, day)).toISOString();
      perProvider[provider].push({
        type: 'normal',
        identifier: Math.floor(rand() * 1e9),
        date,
        processedDate: date,
        originalAmount: amount,
        originalCurrency: 'ILS',
        chargedAmount: amount,
        chargedCurrency: 'ILS',
        description: name,
        status: 'completed',
      });
    }
  }

  // עסקה בתשלומים, כדי שגם המקרה הזה יופיע בדוח
  const instBase = new Date(today.getFullYear(), today.getMonth() - 2, 14);
  for (let i = 0; i < 3; i += 1) {
    const d = new Date(Date.UTC(instBase.getFullYear(), instBase.getMonth() + i, 14)).toISOString();
    perProvider.cal.push({
      type: 'installments',
      identifier: 77123400 + i,
      date: d,
      processedDate: d,
      originalAmount: -3600,
      originalCurrency: 'ILS',
      chargedAmount: -600,
      chargedCurrency: 'ILS',
      description: 'מחסני חשמל מקרר',
      status: 'completed',
      installments: { number: i + 1, total: 6 },
    });
  }

  for (const [key, info] of Object.entries(ACCOUNTS)) {
    merge(db, key, info.label, [
      {
        accountNumber: info.account,
        balance: info.balance,
        balanceDate: new Date().toISOString(),
        currency: 'ILS',
        txns: perProvider[key],
      },
    ]);
  }

  db.updatedAt = new Date().toISOString();
  return db;
}
