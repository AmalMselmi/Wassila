// Accepts "20 123 456", "216 20 123 456", "00216 20123456", "+216 20 123 456" and similar.
export function normalizePhone(input) {
  if (typeof input !== 'string') return input;

  let value = input.replace(/[\s().-]/g, '');
  if (value.startsWith('00')) value = `+${value.slice(2)}`;
  if (/^\d{8}$/.test(value)) return `+216${value}`; // Tunisian local number
  if (/^216\d{8}$/.test(value)) return `+${value}`;
  return value;
}

export function isE164(value) {
  return typeof value === 'string' && /^\+[1-9]\d{7,14}$/.test(value);
}