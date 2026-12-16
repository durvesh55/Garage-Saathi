// Turns English screen text into another language using a phrase table.
// In a key, {} stands for any text and {n} for something that starts with a number or amount.
// In a translation, {} takes them in order, and {1} or {2} picks one.

const PLACEHOLDER = /(\{n?\})/;
const NUMBER = '([−+-]?\\s?[₹\\d][^]*?)';
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function makeTranslator(table) {
  const patterns = Object.keys(table)
    .filter((key) => PLACEHOLDER.test(key))
    // The most specific phrase is tried first.
    .sort((a, b) => b.replace(/\{n?\}/g, '').length - a.replace(/\{n?\}/g, '').length)
    .map((key) => {
      const source = key.split(PLACEHOLDER)
        .map((part) => (part === '{}' ? '([^]+?)' : part === '{n}' ? NUMBER : escape(part)))
        .join('');
      return [new RegExp(`^${source}$`), table[key]];
    });

  function phrase(text) {
    if (Object.hasOwn(table, text)) return table[text];
    for (const [pattern, result] of patterns) {
      const match = pattern.exec(text);
      if (!match) continue;
      let next = 0;
      return result.replace(/\{(\d?)\}/g, (_, n) => translate(match[n ? Number(n) : (next += 1)]));
    }
    return text;
  }

  /** Spaces around the text are kept, because neighbouring pieces rely on them. */
  function translate(text) {
    const trimmed = text.trim();
    if (!trimmed) return text;
    const result = phrase(trimmed);
    return result === trimmed ? text : text.replace(trimmed, () => result);
  }
  return translate;
}
