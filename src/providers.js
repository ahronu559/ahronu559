// הגדרת הספקים: שם בעברית, מזהה בספריית הסקרייפרים, ושדות ההתחברות
// ששמם נלקח מ-SCRAPERS של israeli-bank-scrapers.

/** @typedef {{ key:string, company:string, label:string, kind:'bank'|'card', envPrefix:string, fields:{name:string, env:string, label:string, secret:boolean}[] }} Provider */

/** @type {Provider[]} */
export const PROVIDERS = [
  {
    key: 'leumi',
    company: 'leumi',
    label: 'בנק לאומי',
    kind: 'bank',
    envPrefix: 'LEUMI',
    fields: [
      { name: 'username', env: 'LEUMI_USERNAME', label: 'שם משתמש', secret: false },
      { name: 'password', env: 'LEUMI_PASSWORD', label: 'סיסמה', secret: true },
    ],
  },
  {
    key: 'cal',
    company: 'visaCal',
    label: 'כאל',
    kind: 'card',
    envPrefix: 'CAL',
    fields: [
      { name: 'username', env: 'CAL_USERNAME', label: 'שם משתמש', secret: false },
      { name: 'password', env: 'CAL_PASSWORD', label: 'סיסמה', secret: true },
    ],
  },
  {
    key: 'max',
    company: 'max',
    label: 'מקס',
    kind: 'card',
    envPrefix: 'MAX',
    fields: [
      { name: 'username', env: 'MAX_USERNAME', label: 'שם משתמש', secret: false },
      { name: 'password', env: 'MAX_PASSWORD', label: 'סיסמה', secret: true },
    ],
  },
  {
    key: 'isracard',
    company: 'isracard',
    label: 'ישראכרט',
    kind: 'card',
    envPrefix: 'ISRACARD',
    fields: [
      { name: 'id', env: 'ISRACARD_ID', label: 'תעודת זהות', secret: false },
      { name: 'card6Digits', env: 'ISRACARD_CARD6DIGITS', label: '6 ספרות הכרטיס', secret: false },
      { name: 'password', env: 'ISRACARD_PASSWORD', label: 'סיסמה', secret: true },
    ],
  },
  {
    key: 'amex',
    company: 'amex',
    label: 'אמריקן אקספרס',
    kind: 'card',
    envPrefix: 'AMEX',
    fields: [
      { name: 'id', env: 'AMEX_ID', label: 'תעודת זהות', secret: false },
      { name: 'card6Digits', env: 'AMEX_CARD6DIGITS', label: '6 ספרות הכרטיס', secret: false },
      { name: 'password', env: 'AMEX_PASSWORD', label: 'סיסמה', secret: true },
    ],
  },
];

export const byKey = Object.fromEntries(PROVIDERS.map((p) => [p.key, p]));

/** האם יש ב-env את כל פרטי ההתחברות של הספק */
export function isConfigured(provider, env = process.env) {
  return provider.fields.every((f) => (env[f.env] || '').trim().length > 0);
}

/** בניית אובייקט ההתחברות עבור הסקרייפר */
export function credentialsFor(provider, env = process.env) {
  return Object.fromEntries(provider.fields.map((f) => [f.name, (env[f.env] || '').trim()]));
}

/** אילו שדות חסרים (לשימוש בהודעות שגיאה – בלי לחשוף ערכים) */
export function missingFields(provider, env = process.env) {
  return provider.fields.filter((f) => !(env[f.env] || '').trim()).map((f) => f.env);
}
