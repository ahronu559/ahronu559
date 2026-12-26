import { israelDay } from './config.js';
import { byKey } from './providers.js';

// חישוב כל המספרים שהדוח מציג. מופרד מהרינדור בכוונה,
// כדי שאפשר יהיה לבדוק את החישובים בלי לייצר HTML.

const isExpense = (t) => t.amount < 0;
const isIncome = (t) => t.amount > 0;
const abs = (t) => Math.abs(t.amount);

/** תנועות שאינן הוצאה אמיתית: העברה בין חשבונות, וחיוב כרטיס שכבר נספר בפירוט הכרטיס */
export const TRANSFER_CATEGORIES = new Set(['חיוב כרטיס אשראי', 'העברות ומזומן', 'חיסכון והשקעות']);

/** שם המקור כפי שמוצג בדוח. בכרטיס מוסיפים 4 ספרות אחרונות, כדי לדעת איזה כרטיס חויב */
export function sourceLabel(t) {
  const last4 = String(t.account ?? '').replace(/\D/g, '').slice(-4);
  return byKey[t.provider]?.kind === 'card' && last4 ? `${t.providerLabel} ${last4}` : t.providerLabel;
}

export function monthKey(d) {
  return String(d).slice(0, 7);
}

export function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  const names = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  return `${names[m - 1]} ${y}`;
}

export function monthShort(key) {
  const [y, m] = key.split('-').map(Number);
  const names = ['ינו', 'פבר', 'מרץ', 'אפר', 'מאי', 'יונ', 'יול', 'אוג', 'ספט', 'אוק', 'נוב', 'דצמ'];
  return `${names[m - 1]} ${String(y).slice(2)}`;
}

function sumBy(items, keyFn, valueFn) {
  const map = new Map();
  for (const it of items) {
    const k = keyFn(it);
    const entry = map.get(k) ?? { key: k, total: 0, count: 0, items: [] };
    entry.total += valueFn(it);
    entry.count += 1;
    entry.items.push(it);
    map.set(k, entry);
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

/**
 * זיהוי הוצאות קבועות: בית עסק שמופיע ב-3 חודשים שונים לפחות,
 * עם סכום שחוזר על עצמו (סטיית תקן קטנה מ-20% מהממוצע).
 */
export function findRecurring(expenses) {
  const groups = sumBy(expenses, (t) => t.merchant || t.description, abs);
  const out = [];

  for (const g of groups) {
    const months = new Set(g.items.map((t) => t.month));
    if (months.size < 3) continue;

    const amounts = g.items.map(abs);
    const mean = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    if (mean < 5) continue;
    const variance = amounts.reduce((a, b) => a + (b - mean) ** 2, 0) / amounts.length;
    const cv = Math.sqrt(variance) / mean;
    if (cv > 0.2) continue;

    const last = g.items.reduce((a, b) => (a.date > b.date ? a : b));
    out.push({
      merchant: g.key,
      description: last.description,
      category: last.category,
      provider: sourceLabel(last),
      monthlyAmount: mean,
      occurrences: g.count,
      months: months.size,
      lastDate: last.day,
    });
  }

  return out.sort((a, b) => b.monthlyAmount - a.monthlyAmount);
}

export function analyze(db, { months = 6, includeTransfers = false, today = israelDay() } = {}) {
  const all = db.txns ?? [];

  // חלון הזמן: החודשים האחרונים שיש בהם נתונים, עד החודש הנוכחי.
  // תשלומים עתידיים של כרטיסים מגיעים עם תאריך בחודשים הבאים; הם מוצגים בטבלה
  // אבל לא קובעים את "החודש הנוכחי" ולא נכנסים לסיכומים.
  const thisMonth = today.slice(0, 7);
  const allMonths = [...new Set(all.map((t) => t.month))].filter((m) => m <= thisMonth).sort();
  const future = all.filter((t) => t.month > thisMonth);
  const window = allMonths.slice(-months);
  const windowSet = new Set(window);

  const inWindow = all.filter((t) => windowSet.has(t.month));
  const spendable = includeTransfers
    ? inWindow.filter(isExpense)
    : inWindow.filter((t) => isExpense(t) && !TRANSFER_CATEGORIES.has(t.category));
  const income = inWindow.filter((t) => isIncome(t) && !TRANSFER_CATEGORIES.has(t.category));

  const byMonth = window.map((key) => {
    const exp = spendable.filter((t) => t.month === key);
    const inc = income.filter((t) => t.month === key);
    return {
      key,
      label: monthLabel(key),
      short: monthShort(key),
      expenses: exp.reduce((s, t) => s + abs(t), 0),
      income: inc.reduce((s, t) => s + t.amount, 0),
      count: exp.length,
    };
  });

  const current = byMonth.at(-1) ?? { key: null, expenses: 0, income: 0, count: 0 };
  const previous = byMonth.at(-2) ?? { expenses: 0, income: 0, count: 0 };

  const closed = byMonth.slice(0, -1).filter((m) => m.count > 0);
  const avgMonthly = closed.length ? closed.reduce((s, m) => s + m.expenses, 0) / closed.length : 0;

  // תחזית לסוף החודש הנוכחי, לפי הקצב עד כה
  const curIsThisMonth = current.key === thisMonth;
  const daysElapsed = curIsThisMonth ? Number(today.slice(8, 10)) : 0;
  const daysInMonth = current.key
    ? new Date(Number(current.key.slice(0, 4)), Number(current.key.slice(5, 7)), 0).getDate()
    : 30;
  const projection = curIsThisMonth && daysElapsed > 0
    ? (current.expenses / daysElapsed) * daysInMonth
    : null;

  const curExpenses = spendable.filter((t) => t.month === current.key);

  return {
    generatedAt: new Date().toISOString(),
    demo: !!db.demo,
    updatedAt: db.updatedAt,
    window,
    monthsCovered: allMonths.length,
    totalTxns: all.length,
    futureCount: future.length,
    monthLabels: Object.fromEntries([...new Set(all.map((t) => t.month))].map((m) => [m, monthLabel(m)])),
    accounts: Object.values(db.accounts ?? {}),

    kpi: {
      currentMonth: current.key,
      currentMonthLabel: current.key ? monthLabel(current.key) : '—',
      currentExpenses: current.expenses,
      previousExpenses: previous.expenses,
      changePct: previous.expenses > 0 ? ((current.expenses - previous.expenses) / previous.expenses) * 100 : null,
      avgMonthly,
      projection,
      daysElapsed,
      daysInMonth,
      currentIncome: current.income,
      net: current.income - current.expenses,
      dailyAvg: daysElapsed > 0 ? current.expenses / daysElapsed : 0,
    },

    byMonth,

    byCategory: sumBy(curExpenses, (t) => t.category, abs).map((g) => ({
      key: g.key,
      total: g.total,
      count: g.count,
      share: current.expenses > 0 ? g.total / current.expenses : 0,
      avgPrev: (() => {
        const prev = spendable.filter((t) => t.category === g.key && t.month !== current.key);
        const ms = new Set(prev.map((t) => t.month)).size || 1;
        return prev.reduce((s, t) => s + abs(t), 0) / ms;
      })(),
    })),

    byCategoryWindow: sumBy(spendable, (t) => t.category, abs).map((g) => ({
      key: g.key,
      total: g.total,
      count: g.count,
      perMonth: g.total / Math.max(1, new Set(g.items.map((t) => t.month)).size),
    })),

    topMerchants: sumBy(curExpenses, (t) => t.merchant || t.description, abs)
      .slice(0, 12)
      .map((g) => ({
        key: g.key,
        display: g.items.at(0).description,
        total: g.total,
        count: g.count,
        category: g.items.at(0).category,
      })),

    byProvider: sumBy(curExpenses, (t) => t.providerLabel, abs).map((g) => ({
      key: g.key,
      total: g.total,
      count: g.count,
      share: current.expenses > 0 ? g.total / current.expenses : 0,
    })),

    recurring: findRecurring(spendable),

    largest: [...curExpenses].sort((a, b) => abs(b) - abs(a)).slice(0, 10),

    transactions: [...inWindow, ...future]
      .sort((a, b) => (a.date < b.date ? 1 : -1))
      .map((t) => ({
        day: t.day,
        month: t.month,
        description: t.description,
        memo: t.memo,
        amount: t.amount,
        currency: t.currency,
        category: t.category,
        provider: sourceLabel(t),
        account: t.account,
        status: t.status,
        installments: t.installments ? `${t.installments.number}/${t.installments.total}` : '',
      })),
  };
}
