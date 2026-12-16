import PDFDocument from 'pdfkit';
import { percentText, qtyText } from '../../shared/decimal.js';
import { formatRupees } from '../../shared/money.js';
import { stateName } from '../../shared/states.js';
import { showDate } from '../lib/format.js';
import { drawQr } from '../lib/upi.js';
import { drawLine, registerFonts, wrap } from './text.js';

const MARGIN = 36;
const BOTTOM = 60; // keeps the page number clear
const LINE_HEIGHT = 13;
const MUTED = '#586662';
const BRAND = '#0b4f43';
const RED = '#ad2a1d';

const amount = (paise) => formatRupees(paise).replace('₹', '');

/** Renders an issued bill to a PDF buffer, with a QR code when there is a UPI link. */
export function renderBillPdf(bill, upi = null) {
  const doc = new PDFDocument({
    size: 'A4', margin: 0, bufferPages: true,
    info: { Title: `Bill ${bill.bill_no}`, Author: bill.garage.name },
  });
  const finished = new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  registerFonts(doc);

  const page = {
    doc,
    y: MARGIN,
    left: MARGIN,
    width: doc.page.width - 2 * MARGIN,
    /** Starts a new page if `height` does not fit. Returns true if it did. */
    ensure(height) {
      if (this.y + height <= doc.page.height - BOTTOM) return false;
      doc.addPage();
      this.y = MARGIN;
      return true;
    },
    rule() {
      doc.moveTo(this.left, this.y).lineTo(this.left + this.width, this.y)
        .lineWidth(0.7).strokeColor('#c5cfcb').stroke();
    },
  };
  drawHeader(page, bill);
  drawParties(page, bill);
  drawItems(page, bill);
  drawSummary(page, bill);
  drawFooter(page, bill, upi);
  numberPages(page, bill);
  doc.end();
  return finished;
}

/** Writes [text, style] entries downwards from y, and returns the y below them. */
function drawColumn(doc, x, y, width, entries) {
  for (const [text, style = {}] of entries) {
    if (!text) continue;
    const { size = 9, bold = false } = style;
    for (const line of wrap(doc, text, width, { size, bold })) {
      drawLine(doc, line, x, y, { ...style, width });
      y += size * 1.45;
    }
  }
  return y;
}

function drawHeader(page, bill) {
  const { doc, left, width } = page;
  const { garage } = bill;
  const sideWidth = 170;
  const right = { align: 'right' };
  const garageEnd = drawColumn(doc, left, page.y, width - sideWidth - 20, [
    [garage.name, { size: 17, bold: true, color: BRAND }],
    [garage.address],
    [garage.phone && `Phone: ${garage.phone}`],
    [garage.gstin && `GSTIN: ${garage.gstin}`, { bold: true }],
  ]);
  const billEnd = drawColumn(doc, left + width - sideWidth, page.y, sideWidth, [
    [bill.gst_applied ? 'TAX INVOICE' : 'BILL', { ...right, size: 13, bold: true }],
    [`No. ${bill.bill_no}`, { ...right, bold: true }],
    [`Date: ${showDate(bill.bill_date)}`, right],
    [bill.status === 'cancelled' && 'CANCELLED', { ...right, size: 14, bold: true, color: RED }],
  ]);
  page.y = Math.max(garageEnd, billEnd) + 8;
  page.rule();
  page.y += 8;
}

function drawParties(page, bill) {
  const { doc, left, width } = page;
  const { customer, vehicle } = bill;
  const half = width / 2 - 10;
  const heading = { size: 8, color: MUTED };
  const name = { size: 10.5, bold: true };
  const customerEnd = drawColumn(doc, left, page.y, half, [
    ['Bill to', heading],
    [customer.name, name],
    ...(customer.whatsapp ? [[`Phone: +91 ${customer.whatsapp.slice(2)}`]] : []),
    [customer.gstin && `GSTIN: ${customer.gstin}`],
    [bill.gst_applied && `Place of supply: ${stateName(bill.place_of_supply)} (${bill.place_of_supply})`],
  ]);
  const vehicleEnd = drawColumn(doc, left + width / 2 + 10, page.y, half, vehicle ? [
    ['Vehicle', heading],
    [vehicle.reg_no, name],
    [[vehicle.make, vehicle.model].filter(Boolean).join(' ')],
  ] : []);
  page.y = Math.max(customerEnd, vehicleEnd) + 10;
}

/** Columns that do not apply to this bill are left out, giving names more room. */
function itemColumns(bill, width) {
  const columns = [
    { title: '#', width: 22, text: (line, i) => String(i + 1) },
    { title: 'Item', text: (line) => line.name },
    bill.lines.some((l) => l.hsn_sac) && { title: 'HSN/SAC', width: 54, text: (l) => l.hsn_sac ?? '' },
    { title: 'Qty', width: 56, right: true, text: (l) => `${qtyText(l.qty)} ${l.unit}` },
    { title: 'Rate', width: 62, right: true, text: (l) => amount(l.unit_price) },
    bill.discount_amount > 0 && { title: 'Discount', width: 56, right: true, text: (l) => amount(l.discount) },
    bill.gst_applied && { title: 'Taxable', width: 64, right: true, text: (l) => amount(l.taxable) },
    bill.gst_applied && { title: 'GST', width: 32, right: true, text: (l) => `${percentText(l.gst_rate)}%` },
    { title: 'Amount', width: 66, right: true, text: (l) => amount(l.total) },
  ].filter(Boolean);
  const fixed = columns.reduce((total, c) => total + (c.width ?? 0), 0);
  columns.find((c) => !c.width).width = width - fixed;
  return columns;
}

/** cells holds the wrapped lines of each column. */
function drawRow(page, columns, cells, style = {}) {
  let x = page.left;
  columns.forEach((c, i) => {
    cells[i].forEach((text, n) =>
      drawLine(page.doc, text, x + 3, page.y + 3 + n * LINE_HEIGHT, {
        ...style, width: c.width - 6, align: c.right ? 'right' : 'left',
      })
    );
    x += c.width;
  });
}

function drawItems(page, bill) {
  const { doc, left, width } = page;
  const columns = itemColumns(bill, width);
  const drawHeadings = () => {
    doc.rect(left, page.y, width, 18).fill('#e2efeb');
    drawRow(page, columns, columns.map((c) => [c.title]), { size: 8.5, bold: true, color: BRAND });
    page.y += 18;
  };
  page.ensure(60);
  drawHeadings();
  bill.lines.forEach((line, index) => {
    const cells = columns.map((c) =>
      wrap(doc, c.text(line, index), c.width - 6, { size: 9, bold: false })
    );
    const height = Math.max(...cells.map((lines) => lines.length)) * LINE_HEIGHT + 6;
    if (page.ensure(height)) drawHeadings();
    drawRow(page, columns, cells);
    page.y += height;
    page.rule();
  });
  page.y += 10;
}

const taxHeads = (bill) =>
  !bill.gst_applied ? [] : bill.inter_state ? [['IGST', 'igst']] : [['CGST', 'cgst'], ['SGST', 'sgst']];

function drawSummary(page, bill) {
  const { doc, left, width } = page;
  const totals = [
    ['Subtotal', bill.subtotal],
    bill.discount_amount > 0 && ['Discount', -bill.discount_amount],
    bill.discount_amount > 0 && bill.gst_applied && ['Taxable value', bill.taxable],
    ...taxHeads(bill).map(([label, key]) => [label, bill[key]]),
    bill.round_off !== 0 && ['Round off', bill.round_off],
    ['Total', bill.grand_total, { size: 12, bold: true }],
    bill.status !== 'cancelled' && ['Paid', bill.paid_total],
    bill.status !== 'cancelled' && ['Balance due', bill.balance, { bold: true }],
  ].filter(Boolean);
  const rates = bill.gst_applied ? taxByRate(bill) : [];
  page.ensure(Math.max(totals.length * 17, (rates.length + 1) * 14));

  const boxWidth = 190;
  const x = left + width - boxWidth;
  let y = page.y;
  for (const [label, value, style = {}] of totals) {
    drawLine(doc, label, x, y, style);
    drawLine(doc, formatRupees(value), x, y, { ...style, width: boxWidth - 3, align: 'right' });
    y += (style.size ?? 9) + 7;
  }
  page.y = Math.max(y, drawTaxTable(page, bill, rates)) + 8;
}

function taxByRate(bill) {
  const rates = new Map();
  for (const line of bill.lines) {
    const sum = rates.get(line.gst_rate) ??
      { gst_rate: line.gst_rate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    for (const key of ['taxable', 'cgst', 'sgst', 'igst']) sum[key] += line[key];
    rates.set(line.gst_rate, sum);
  }
  return [...rates.values()].sort((a, b) => a.gst_rate - b.gst_rate);
}

function drawTaxTable({ doc, left, y }, bill, rates) {
  if (!rates.length) return y;
  const columns = [
    ['GST rate', 'gst_rate', 50], ['Taxable', 'taxable', 72],
    ...taxHeads(bill).map(([label, key]) => [label, key, 66]),
  ];
  const drawCells = (textOf, style) => {
    let x = left;
    columns.forEach((c, i) => {
      drawLine(doc, textOf(c), x, y, { size: 8.5, ...style, width: c[2], align: i ? 'right' : 'left' });
      x += c[2];
    });
    y += 14;
  };
  drawCells(([label]) => label, { color: MUTED });
  for (const rate of rates) {
    drawCells(([, key]) => (key === 'gst_rate' ? `${percentText(rate[key])}%` : amount(rate[key])));
  }
  return y;
}

function drawFooter(page, bill, upi) {
  const { doc, left, width } = page;
  if (bill.notes) {
    for (const line of wrap(doc, `Note: ${bill.notes}`, width, { size: 9, bold: false })) {
      page.ensure(LINE_HEIGHT);
      drawLine(doc, line, left, page.y);
      page.y += LINE_HEIGHT;
    }
  }
  page.ensure(upi ? 120 : 70);
  page.y += 12;
  if (upi) {
    drawQr(doc, upi, left, page.y, 84);
    drawLine(doc, 'Scan to pay', left + 96, page.y + 22, { bold: true });
    drawLine(doc, `${formatRupees(bill.balance)} by any UPI app`, left + 96, page.y + 37, { color: MUTED });
  }
  const box = { width: 220, align: 'right' };
  const x = left + width - box.width;
  const [signer] = wrap(doc, `For ${bill.garage.name}`, box.width, { size: 9, bold: false });
  drawLine(doc, signer, x, page.y, box);
  drawLine(doc, 'Authorised signatory', x, page.y + 42, { ...box, size: 8, color: MUTED });
}

function numberPages({ doc, left, width }, bill) {
  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    const y = doc.page.height - 36;
    const style = { size: 8, color: MUTED };
    drawLine(doc, bill.bill_no, left, y, style);
    drawLine(doc, `Page ${i + 1} of ${count}`, left, y, { ...style, width, align: 'right' });
  }
}
