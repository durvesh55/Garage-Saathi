import QRCode from 'qrcode';
import { upiLink } from '../../shared/upi.js';

const PAYABLE = ['pending', 'partially_paid'];

/** The UPI link for what is still due, or null when there is nothing to pay or no UPI ID. */
export async function billUpiLink(db, garageId, bill) {
  if (!PAYABLE.includes(bill.status)) return null;
  // Uses today's UPI ID, not the one saved on the bill, so money never goes to an old account.
  const garage = await db('garages').where({ id: garageId }).first('name', 'upi_id');
  if (!garage.upi_id) return null;
  return upiLink({
    upiId: garage.upi_id, name: garage.name, amount: bill.balance, note: `Bill ${bill.bill_no}`,
  });
}

export const qrSvg = (text) => QRCode.toString(text, { type: 'svg', margin: 2 });

/** Draws a QR code into a PDF as plain squares, so it stays sharp at any size. */
export function drawQr(doc, text, x, y, size) {
  const { modules } = QRCode.create(text);
  const cell = size / modules.size;
  for (let row = 0; row < modules.size; row++) {
    for (let col = 0; col < modules.size; col++) {
      // A hair of overlap hides the seams some PDF viewers draw between squares.
      if (modules.get(row, col)) doc.rect(x + col * cell, y + row * cell, cell + 0.05, cell + 0.05);
    }
  }
  doc.fill('#000');
}
