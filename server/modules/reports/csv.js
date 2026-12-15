function cell(value) {
  let text = String(value ?? '');
  // Stops a spreadsheet from running a customer's name as a formula.
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** columns: [[heading, key, format?]]. The BOM makes Excel read Indian scripts. */
export function toCsv(columns, rows) {
  const lines = [
    columns.map(([heading]) => cell(heading)),
    ...rows.map((row) => columns.map(([, key, format]) => cell(format ? format(row[key]) : row[key]))),
  ];
  return `﻿${lines.map((line) => line.join(',')).join('\r\n')}\r\n`;
}
