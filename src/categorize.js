import fs from 'node:fs';
import path from 'node:path';
import { RULES, UNCATEGORIZED, CARD_BILL, BANK_CARD_BILL_WORDS } from './categories.js';
import { DATA_DIR } from './config.js';

const OVERRIDES_PATH = path.join(DATA_DIR, 'overrides.json');

/** נרמול תיאור: אותיות קטנות, בלי ניקוד, בלי גרשיים שונים, רווח אחד */
export function normalize(text) {
  return String(text ?? '')
    .replace(/[\u0591-\u05C7]/g, '')          // ניקוד וטעמים
    .replace(/[״”“"]/g, '"')
    .replace(/[׳’‘']/g, "'")
    .replace(/[\u200e\u200f\u202a-\u202e]/g, '') // סימני כיווניות
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** ניקוי שם בית עסק לצורך קיבוץ: הסרת מספרי סניף, תאריכים, מספרי תשלום */
export function merchantKey(description) {
  // הערה: \b ב-JS מבוסס על [A-Za-z0-9_] בלבד, ולכן לא עובד לפני אות עברית.
  let s = normalize(description);
  s = s.replace(/תשלום\s*\d+\s*(?:מתוך|\/)\s*\d+/g, '');
  s = s.replace(/תשלום\s*\d+\s*$/g, '');
  s = s.replace(/סניף\s*\d+/g, '');
  s = s.replace(/(?<!\d)\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?(?!\d)/g, '');
  s = s.replace(/(?<!\d)\d{4,}(?!\d)/g, '');
  s = s.replace(/[*#]+/g, ' ');
  return s.replace(/\s+/g, ' ').trim() || normalize(description);
}

function loadOverrides() {
  try {
    if (!fs.existsSync(OVERRIDES_PATH)) return [];
    const raw = JSON.parse(fs.readFileSync(OVERRIDES_PATH, 'utf8'));
    const list = Array.isArray(raw) ? raw : Object.entries(raw).map(([match, category]) => ({ match, category }));
    return list
      .filter((o) => o && o.match && o.category)
      .map((o) => ({ match: normalize(o.match), category: String(o.category) }));
  } catch (err) {
    console.warn(`אזהרה: לא הצלחתי לקרוא את ${OVERRIDES_PATH} – ${err.message}`);
    return [];
  }
}

// אותיות השימוש בעברית. "בשופרסל" ו"לשופרסל" צריכים להתאים ל"שופרסל",
// אבל "מיכאל" לא אמור להתאים ל"כאל".
const PREFIX_LETTERS = 'והבלמשכאיתנ';
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const LATIN = /^[a-z0-9&.' -]+$/;

/**
 * טבלת חוקים מקומפלת, נבנית פעם אחת בטעינת המודול.
 * whole = נדרש גבול גם בסוף המילה. זה נכון למילות מפתח קצרות, שאחרת
 * היו נבלעות בתוך מילים אחרות ("בר" בתוך "ברזילי", "דן" בתוך "דני").
 * מילת מפתח שנכתבה עם רווח בסוף מסומנת כך במפורש.
 */
const COMPILED = (() => {
  const out = [];
  RULES.forEach((rule, ruleIndex) => {
    for (const kw of rule.keywords) {
      const explicitWhole = /\s$/.test(kw);
      const needle = normalize(kw);
      if (!needle) continue;
      const latin = LATIN.test(needle);
      const whole = explicitWhole || (latin ? needle.length <= 4 : needle.length <= 3);
      out.push({ category: rule.category, needle, whole, score: needle.length, ruleIndex });
    }
  });
  return out;
})();

export function compiledRuleCount() {
  return COMPILED.length;
}

/**
 * האם מילת המפתח מופיעה בתחילת מילה בתוך הטקסט.
 * כברירת מחדל הסוף פתוח, כדי ש"סופר" יתאים ל"סופרמרקט";
 * עם whole נדרש גבול גם בסוף.
 */
export function containsAtWordStart(haystack, needle, whole = false) {
  if (!needle) return false;
  let from = 0;
  for (;;) {
    const i = haystack.indexOf(needle, from);
    if (i === -1) return false;
    let okStart = i === 0;
    if (!okStart) {
      const prev = haystack[i - 1];
      if (!LETTER_OR_DIGIT.test(prev)) okStart = true;
      // אות שימוש בודדת לפני המילה היא גבול לגיטימי, אם היא עצמה פותחת מילה
      else if (PREFIX_LETTERS.includes(prev) && (i === 1 || !LETTER_OR_DIGIT.test(haystack[i - 2]))) okStart = true;
    }
    if (okStart) {
      if (!whole) return true;
      const after = haystack[i + needle.length];
      if (after === undefined || !LETTER_OR_DIGIT.test(after)) return true;
    }
    from = i + 1;
  }
}

let overridesCache = null;
export function reloadOverrides() {
  overridesCache = loadOverrides();
  return overridesCache;
}

/**
 * סיווג תנועה לקטגוריה.
 * הכלל: מילת המפתח הארוכה ביותר שמתאימה מנצחת, כך ש"סופר פארם" גובר על "סופר"
 * ו"ביטוח לאומי קצבה" גובר על "ביטוח". שוויון נשבר לפי סדר החוקים בקובץ.
 */
export function categorize(description, memo = '', { bank = false } = {}) {
  const haystack = normalize(`${description} ${memo}`);
  if (!haystack) return UNCATEGORIZED;

  if (overridesCache === null) overridesCache = loadOverrides();
  for (const o of overridesCache) {
    if (haystack.includes(o.match)) return o.category;
  }

  // בדף חשבון בנק, שורה שנפתחת בשם חברת אשראי היא החיוב החודשי של הכרטיס.
  // בדף הכרטיס עצמו אותן מילים יכולות להיות סתם בית עסק, ולכן זה רק לבנק.
  if (bank && BANK_CARD_BILL_WORDS.some((w) => containsAtWordStart(haystack, normalize(w), true))
    && !haystack.includes('מקס סטוק')) return CARD_BILL;

  // המילה הארוכה ביותר שמתאימה מנצחת; שוויון נשבר לפי סדר החוקים בקובץ
  let best = null;
  for (const rule of COMPILED) {
    if (best && rule.score < best.score) continue;
    if (!containsAtWordStart(haystack, rule.needle, rule.whole)) continue;
    if (!best || rule.score > best.score || rule.ruleIndex < best.ruleIndex) best = rule;
  }

  return best ? best.category : UNCATEGORIZED;
}

/** הוספת חוק אישי שיישמר בין הרצות */
export function addOverride(match, category) {
  const current = fs.existsSync(OVERRIDES_PATH)
    ? JSON.parse(fs.readFileSync(OVERRIDES_PATH, 'utf8'))
    : [];
  const list = Array.isArray(current) ? current : Object.entries(current).map(([m, c]) => ({ match: m, category: c }));
  list.unshift({ match, category });
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(OVERRIDES_PATH, JSON.stringify(list, null, 2), 'utf8');
  overridesCache = null;
  return list.length;
}
