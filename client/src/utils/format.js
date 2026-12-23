export function formatMoney(millimes, language) {
  return new Intl.NumberFormat(`${language}-TN`, {
    style: 'currency',
    currency: 'TND',
    minimumFractionDigits: 3,
  }).format(millimes / 1000);
}

export function formatDate(value, language, options = { dateStyle: 'medium' }) {
  return new Intl.DateTimeFormat(`${language}-TN`, options).format(new Date(value));
}

/** "4,500" or "4.5" (dinars) -> 4500 (millimes). Returns NaN if it is not a number. */
export function tndToMillimes(text) {
  const value = Number(String(text).replace(',', '.').trim());
  return Number.isFinite(value) && String(text).trim() !== '' ? Math.round(value * 1000) : NaN;
}

export const millimesToTnd = (millimes) => String(millimes / 1000);

/** Removes empty values so they are not sent as empty query parameters. */
export function withoutEmpty(params) {
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== '' && value != null));
}