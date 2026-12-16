import { Fragment, options } from 'preact';
import { HINDI } from './hindi.js';
import { makeTranslator } from './translate.js';

const KEY = 'gs-language';

function saved() {
  try {
    return localStorage.getItem(KEY) === 'hi' ? 'hi' : 'en';
  } catch {
    return 'en'; // storage can be blocked
  }
}

export const lang = saved();
const hindi = makeTranslator(HINDI);
/** For text that does not pass through the screen, such as a confirm box. */
export const t = (text) => (lang === 'hi' ? hindi(text) : text);

/** Reloads, so that every screen is drawn again in the chosen language. */
export function setLang(next) {
  localStorage.setItem(KEY, next);
  location.reload();
}

const ATTRIBUTES = ['placeholder', 'title', 'aria-label', 'alt', 'data-label'];
const isText = (child) => typeof child === 'string' || typeof child === 'number';
const isBlank = (child) => child === null || child === undefined || typeof child === 'boolean';

function localizeList(children) {
  // "Paid {amount} this month" arrives in pieces, but Hindi needs the whole sentence.
  if (children.every((child) => isText(child) || isBlank(child))) {
    const whole = children.filter(isText).join('');
    const translated = hindi(whole);
    if (translated !== whole) return translated;
  }
  return children.map((child) => (typeof child === 'string' ? hindi(child) : child));
}

/** Translates the text of each element as Preact creates it. */
function localize({ type, props }) {
  if (!props || props.translate === 'no') return;
  for (const name of ATTRIBUTES) {
    if (typeof props[name] === 'string') props[name] = hindi(props[name]);
  }
  const { children } = props;
  // An option without a value sends its text, which must stay English.
  if (type === 'option' && props.value === undefined && typeof children === 'string') props.value = children;
  if (typeof children === 'string') props.children = hindi(children);
  else if (Array.isArray(children)) props.children = localizeList(children);
}

export function applyLanguage() {
  document.documentElement.lang = lang === 'hi' ? 'hi' : 'en';
  if (lang !== 'hi') return;
  const previous = options.vnode;
  options.vnode = (vnode) => {
    if (typeof vnode.type === 'string' || vnode.type === Fragment) localize(vnode);
    previous?.(vnode);
  };
}
