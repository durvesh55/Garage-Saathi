import { fileURLToPath } from 'node:url';

const font = (name) => fileURLToPath(new URL(`./fonts/${name}.ttf`, import.meta.url));

// The main font has no Devanagari letters, so Hindi and Marathi use a second one.
const RUNS = /[ऀ-ॿ‌‍]+|[^ऀ-ॿ‌‍]+/g;
const fontFor = (run, bold) =>
  `${/[ऀ-ॿ]/.test(run) ? 'devanagari' : 'latin'}${bold ? '-bold' : ''}`;

export function registerFonts(doc) {
  doc.registerFont('latin', font('NotoSans-Regular'));
  doc.registerFont('latin-bold', font('NotoSans-Bold'));
  doc.registerFont('devanagari', font('NotoSansDevanagari-Regular'));
  doc.registerFont('devanagari-bold', font('NotoSansDevanagari-Bold'));
}

const widthOf = (doc, text, { size, bold }) =>
  (text.match(RUNS) ?? []).reduce(
    (total, run) => total + doc.font(fontFor(run, bold)).fontSize(size).widthOfString(run),
    0
  );

/** Cuts a word that is wider than the line, such as a long part number. */
function breakWord(doc, word, width, style) {
  const pieces = [];
  let piece = '';
  for (const { segment } of new Intl.Segmenter().segment(word)) {
    if (piece && widthOf(doc, piece + segment, style) > width) {
      pieces.push(piece);
      piece = '';
    }
    piece += segment;
  }
  return [...pieces, piece];
}

export function wrap(doc, text, width, style) {
  const lines = [];
  for (const paragraph of String(text).split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const joined = line ? `${line} ${word}` : word;
      if (widthOf(doc, joined, style) <= width) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      const pieces = breakWord(doc, word, width, style);
      lines.push(...pieces.slice(0, -1));
      line = pieces.at(-1);
    }
    lines.push(line);
  }
  return lines;
}

/** Draws one line of text with its top at y, aligned inside `width`. */
export function drawLine(doc, text, x, y, options = {}) {
  const { size = 9, bold = false, color = '#17211f', align = 'left', width = 0 } = options;
  let left = align === 'right' ? x + width - widthOf(doc, text, { size, bold }) : x;
  for (const run of text.match(RUNS) ?? []) {
    doc.font(fontFor(run, bold)).fontSize(size).fillColor(color);
    // Share a baseline, because the two fonts have different line heights.
    doc.text(run, left, y + size, { lineBreak: false, baseline: 'alphabetic' });
    left += doc.widthOfString(run);
  }
}
