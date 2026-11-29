import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import en from '../locales/en.json';
import { SUPPORTED_CODES, PSEUDO_CODE, pseudoize } from './languages.js';

// English is bundled (it is the fallback); every other language loads on demand.
const loaders = import.meta.glob('../locales/*.json');

const lazyBackend = {
  type: 'backend',
  init() {},
  read(lng, _ns, cb) {
    const load = loaders[`../locales/${lng}.json`];
    if (!load) return cb(null, {});
    load().then(m => cb(null, m.default)).catch(err => cb(err, null));
  },
};

const pseudoPostProcessor = {
  type: 'postProcessor',
  name: 'pseudo',
  process: (value) => pseudoize(value),
};

const supportedLngs = import.meta.env.DEV ? [...SUPPORTED_CODES, PSEUDO_CODE] : SUPPORTED_CODES;

// Registered before init so the language picked at startup is handled too.
i18n.on('languageChanged', (lng) => {
  document.documentElement.lang = lng === PSEUDO_CODE ? 'en' : lng;
  i18n.options.postProcess = lng === PSEUDO_CODE ? ['pseudo'] : false;
});

i18n
  .use(lazyBackend)
  .use(pseudoPostProcessor)
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: { en: { translation: en } },
    partialBundledLanguages: true,
    fallbackLng: 'en',
    supportedLngs,
    nonExplicitSupportedLngs: true,
    load: 'languageOnly',
    interpolation: { escapeValue: false },
    postProcess: false,
    detection: {
      order: ['localStorage', 'navigator'],
      caches: [], // only an explicit user choice is saved (setUserLanguage), so device changes are still followed
      lookupLocalStorage: 'bloop_lang',
    },
    react: { useSuspense: false, bindI18n: 'languageChanged loaded' },
    saveMissing: false,
    parseMissingKeyHandler: import.meta.env.DEV
      ? (key) => { console.warn('[i18n] missing key:', key); return key; }
      : undefined,
  });

// Call for an explicit user choice; switches language and remembers it over device detection.
export function setUserLanguage(code) {
  i18n.changeLanguage(code);
  try { localStorage.setItem('bloop_lang', code); } catch { /* storage unavailable */ }
}

export default i18n;