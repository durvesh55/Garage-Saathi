import { paiseToDecimal } from '../../../shared/money.js';
import { ISSUED, paymentsReceived } from './accounting.js';

// The control characters XML does not allow are dropped.
const xml = (value) =>
  String(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const tallyDate = (date) => date.replaceAll('-', '');

const ACCOUNTS = { Sales: 'Sales Accounts', 'Round Off': 'Indirect Expenses' };
const TAXES = { CGST: 'cgst', SGST: 'sgst', IGST: 'igst' };
const moneyAccount = (method) => (method === 'cash' ? 'Cash' : 'Bank Receipts');

// The number keeps two customers with the same name apart.
const partyName = (name, whatsapp) => `${name} (${whatsapp.slice(-10)})`;

const ledger = (name, parent, extra = '') =>
  `<TALLYMESSAGE><LEDGER NAME="${xml(name)}" ACTION="Create"><NAME>${xml(name)}</NAME>` +
  `<PARENT>${xml(parent)}</PARENT>${extra}</LEDGER></TALLYMESSAGE>`;

/** Amounts follow Tally: debits are negative and marked "deemed positive". */
const entry = (name, credit) =>
  `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(name)}</LEDGERNAME>` +
  `<ISDEEMEDPOSITIVE>${credit < 0 ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>` +
  `<AMOUNT>${paiseToDecimal(credit)}</AMOUNT></ALLLEDGERENTRIES.LIST>`;

// The same REMOTEID every time lets Tally recognise a voucher it already has.
const voucher = ({ type, id, date, number, party, narration, entries }) =>
  `<TALLYMESSAGE><VOUCHER REMOTEID="${xml(id)}" VCHTYPE="${type}" ACTION="Create">` +
  `<DATE>${tallyDate(date)}</DATE><VOUCHERTYPENAME>${type}</VOUCHERTYPENAME>` +
  `<VOUCHERNUMBER>${xml(number)}</VOUCHERNUMBER><PARTYLEDGERNAME>${xml(party)}</PARTYLEDGERNAME>` +
  `<NARRATION>${xml(narration)}</NARRATION>` +
  `${entries.filter(([, amount]) => amount !== 0).map(([name, amount]) => entry(name, amount)).join('')}` +
  '</VOUCHER></TALLYMESSAGE>';

/** Sales and receipts as a Tally import file, with the ledgers they need. */
export async function tallyXml(db, garageId, { from, to }) {
  const bills = await db('bills')
    .where({ garage_id: garageId }).whereIn('status', ISSUED)
    .whereBetween('bill_date', [from, to]).orderBy(['bill_date', 'id']);
  const payments = await paymentsReceived(db, garageId, { from, to });

  const parties = new Map();
  const messages = [];
  for (const bill of bills) {
    const { whatsapp, gstin } = JSON.parse(bill.customer_snapshot);
    const party = partyName(bill.customer_name, whatsapp);
    parties.set(party, gstin ?? parties.get(party));
    messages.push(voucher({
      type: 'Sales', id: `gs-${garageId}-bill-${bill.id}`, date: bill.bill_date, number: bill.bill_no,
      party, narration: `Bill ${bill.bill_no}${bill.vehicle_reg_no ? `, ${bill.vehicle_reg_no}` : ''}`,
      entries: [
        [party, -bill.grand_total],
        ['Sales', bill.taxable],
        ...Object.entries(TAXES).map(([name, key]) => [name, bill[key]]),
        ['Round Off', bill.round_off],
      ],
    }));
  }
  for (const payment of payments) {
    const party = partyName(payment.customer_name, payment.whatsapp);
    if (!parties.has(party)) parties.set(party, null);
    messages.push(voucher({
      type: 'Receipt', id: `gs-${garageId}-payment-${payment.payment_id}`, date: payment.paid_date,
      number: payment.payment_id, party, narration: `Payment for ${payment.bill_no} by ${payment.method}`,
      entries: [[moneyAccount(payment.method), -payment.amount], [party, payment.amount]],
    }));
  }

  const ledgers = [
    ...Object.entries(ACCOUNTS).map(([name, parent]) => ledger(name, parent)),
    ...Object.keys(TAXES).map((name) => ledger(name, 'Duties & Taxes')),
    ledger('Bank Receipts', 'Bank Accounts'),
    ...[...parties].map(([name, gstin]) =>
      ledger(name, 'Sundry Debtors', gstin ? `<PARTYGSTIN>${xml(gstin)}</PARTYGSTIN>` : '')),
  ];
  return '<?xml version="1.0" encoding="UTF-8"?>\n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>' +
    '<BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>All Masters</REPORTNAME></REQUESTDESC><REQUESTDATA>\n' +
    `${[...ledgers, ...messages].join('\n')}\n</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>\n`;
}
