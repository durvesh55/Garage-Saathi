import { lang, setLang } from '../lib/i18n.js';

/** Switches between English and Hindi. Each name is written in its own language. */
export const LanguageButton = ({ class: className }) => (
  <button type="button" translate="no" class={className} onClick={() => setLang(lang === 'hi' ? 'en' : 'hi')}>
    {lang === 'hi' ? 'English' : 'हिंदी'}
  </button>
);
