import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import fr from './locales/fr.json';
import ar from './locales/ar.json';

const SUPPORTED = ['fr', 'ar'];
const STORAGE_KEY = 'wassila.lang';

function initialLanguage() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (SUPPORTED.includes(stored)) return stored;
  } catch {
    // Storage unavailable: fall back to the browser language.
  }
  return navigator.language?.toLowerCase().startsWith('ar') ? 'ar' : 'fr';
}

function applyLanguage(language) {
  const base = SUPPORTED.includes(language) ? language : 'fr';
  document.documentElement.lang = base;
  // This single attribute flips the whole layout (CSS uses logical properties).
  document.documentElement.dir = base === 'ar' ? 'rtl' : 'ltr';
  try {
    localStorage.setItem(STORAGE_KEY, base);
  } catch {
    // Storage unavailable: the choice just will not be remembered.
  }
}

i18n.use(initReactI18next).init({
  resources: { fr: { translation: fr }, ar: { translation: ar } },
  lng: initialLanguage(),
  fallbackLng: 'fr',
  supportedLngs: SUPPORTED,
  interpolation: { escapeValue: false }, // React already escapes output
  react: { useSuspense: false },
  initAsync: false, // resources are bundled, so there is nothing to wait for
});

i18n.on('languageChanged', applyLanguage);
applyLanguage(i18n.language);

export default i18n;