import { describe, expect, it } from 'vitest';
import i18n from '../i18n.js';
import fr from '../locales/fr.json';
import ar from '../locales/ar.json';

// Lists every translation as { "nav.home": "Accueil", ... }.
function flatten(object, prefix = '') {
  return Object.entries(object).flatMap(([key, value]) =>
    typeof value === 'object' && value !== null
      ? flatten(value, `${prefix}${key}.`)
      : [[`${prefix}${key}`, value]]
  );
}

const placeholders = (text) => (text.match(/\{\{\w+\}\}/g) ?? []).sort();

describe('translations', () => {
  const frEntries = flatten(fr);
  const arEntries = flatten(ar);

  it('French and Arabic have exactly the same keys', () => {
    expect(arEntries.map(([key]) => key).sort()).toEqual(frEntries.map(([key]) => key).sort());
  });

  it('no translation is empty', () => {
    for (const [key, value] of [...frEntries, ...arEntries]) {
      expect(typeof value === 'string' && value.trim().length > 0, key).toBe(true);
    }
  });

  it('placeholders such as {{seconds}} are the same in both languages', () => {
    const arByKey = Object.fromEntries(arEntries);
    for (const [key, value] of frEntries) {
      expect(placeholders(arByKey[key]), key).toEqual(placeholders(value));
    }
  });
});

describe('language switch', () => {
  it('Arabic makes the page right-to-left and French restores left-to-right', async () => {
    await i18n.changeLanguage('ar');
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('ar');

    await i18n.changeLanguage('fr');
    expect(document.documentElement.dir).toBe('ltr');
    expect(document.documentElement.lang).toBe('fr');
  });

  it('remembers the chosen language', async () => {
    await i18n.changeLanguage('ar');
    expect(localStorage.getItem('wassila.lang')).toBe('ar');
  });
});