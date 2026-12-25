import { conflict, notFound } from '../../lib/errors.js';
import { expiredLink, linkExpired, tokenForSending } from '../../lib/links.js';
import { billUpiLink } from '../../lib/upi.js';
import { renderBillPdf } from '../../pdf/billPdf.js';
import { billMessage } from '../../whatsapp/message.js';
import { logChange } from './audit.js';
import { getBill } from './service.js';

/** Finds a bill from the unguessable token in a customer's link. */
export async function getBillByToken(db, config, token) {
  const row = await db('bills').where({ public_token: token })
    .first('id', 'garage_id', 'public_token_at', 'issued_at');
  if (!row) throw notFound('Bill');
  if (linkExpired(config, row.public_token_at ?? row.issued_at)) throw expiredLink();
  const bill = await getBill(db, row.garage_id, row.id);
  if (bill.status === 'draft') throw notFound('Bill');
  return { garageId: row.garage_id, bill };
}

export async function sendPdf(res, db, garageId, bill) {
  if (bill.status === 'draft') throw conflict('Issue the bill before making a PDF');
  const pdf = await renderBillPdf(bill, await billUpiLink(db, garageId, bill));
  res
    .type('application/pdf')
    .set({
      'Content-Disposition': `inline; filename="${bill.bill_no.replaceAll('/', '-')}.pdf"`,
      // Payments and cancelling change the bill, and it holds personal details.
      'Cache-Control': 'private, no-store',
    })
    .send(pdf);
}

export async function sendOnWhatsApp(db, config, sender, ctx, id) {
  const bill = await getBill(db, ctx.garageId, id);
  if (bill.status === 'draft') throw conflict('Issue the bill before sending it');
  if (bill.status === 'cancelled') throw conflict('This bill is cancelled');
  if (!bill.customer.whatsapp) throw conflict('A counter sale has no WhatsApp number');

  const public_token = await tokenForSending(db, config, {
    table: 'bills', garageId: ctx.garageId, id, fallback: 'issued_at',
  });
  const url = config.publicBaseUrl && `${config.publicBaseUrl}/#/bill/${public_token}`;
  // Today's UPI ID, not the one from when the bill was made, so money never goes to an old account.
  const garage = await db('garages').where({ id: ctx.garageId }).first('upi_id');
  // The bill keeps the number it was issued with. Send to today's, in case that one was mistyped.
  const current = await db('customers').where({ id: bill.customer_id, garage_id: ctx.garageId }).first('whatsapp');
  const result = await sender.send({
    to: current?.whatsapp || bill.customer.whatsapp, text: billMessage(bill, url, garage.upi_id),
  });
  // With a link we only know that WhatsApp was opened, not that staff pressed send.
  await logChange(db, ctx, id, result.type === 'sent' ? 'whatsapp_sent' : 'whatsapp_opened');
  return result;
}
