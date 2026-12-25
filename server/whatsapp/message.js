import { qtyText } from '../../shared/decimal.js';
import { formatRupees } from '../../shared/money.js';
import { showDate } from '../lib/format.js';

const MAX_ITEMS = 15; // keeps long bills readable

function itemList(lines) {
  const items = lines.slice(0, MAX_ITEMS).map((line) =>
    line.type === 'part' ? `- ${line.name} x ${qtyText(line.qty)} ${line.unit}` : `- ${line.name}`
  );
  if (lines.length > MAX_ITEMS) items.push(`- and ${lines.length - MAX_ITEMS} more`);
  return items;
}

/** Joins sections with a blank line between them, skipping empty lines and sections. */
const compose = (sections) =>
  sections.map((lines) => lines.filter(Boolean).join('\n')).filter(Boolean).join('\n\n');

/**
 * How to pay what is still due, or nothing when it is all paid. WhatsApp does not make upi://
 * links tappable, so the UPI ID is written out and the button is on the bill's own page.
 */
const waysToPay = (bill, upiId) =>
  bill.balance > 0
    ? [
        `*Ways to pay ${formatRupees(bill.balance)}*`,
        upiId && `UPI ID: ${upiId}`,
        upiId && 'Use Google Pay, PhonePe, Paytm or any UPI app.',
        upiId && `Write ${bill.bill_no} in the payment note.`,
        upiId ? 'Or pay at the garage.' : 'Pay at the garage.',
      ]
    : [];

const billLink = (bill, url) => [url && `${bill.balance > 0 ? 'View and pay' : 'View'} your bill: ${url}`];

/** `url` is null until the app has a public address, and `upiId` until the owner adds one. */
export const billMessage = (bill, url, upiId) =>
  compose([
    [`Hello ${bill.customer.name},`, `Here is your bill from ${bill.garage.name}.`],
    [
      `Bill no: ${bill.bill_no}`,
      `Date: ${showDate(bill.bill_date)}`,
      bill.vehicle && `Vehicle: ${bill.vehicle.reg_no}`,
    ],
    itemList(bill.lines),
    [
      `*Total: ${formatRupees(bill.grand_total)}*`,
      bill.paid_total > 0 && `Paid: ${formatRupees(bill.paid_total)}`,
      bill.balance > 0 ? `Balance due: ${formatRupees(bill.balance)}` : 'Fully paid. Thank you!',
    ],
    waysToPay(bill, upiId),
    billLink(bill, url),
  ]);

/** The owner's end-of-day note. */
export const daySummaryMessage = ({ garage, date, delivered, bills, billed, received, spent, cashInHand, owed, lowStock }) =>
  compose([
    [`*${garage.name}*`, `Day summary, ${showDate(date)}`],
    [
      `Vehicles delivered: ${delivered}`,
      `Bills made: ${bills} (${formatRupees(billed)})`,
      `Money received: ${formatRupees(received)}`,
      `Money paid out: ${formatRupees(spent)}`,
      `Cash in hand from today: ${formatRupees(cashInHand)}`,
    ],
    [`Customers still owe: ${formatRupees(owed)}`, lowStock > 0 && `Parts running low: ${lowStock}`],
  ]);

export const serviceReminderMessage = ({ customerName, regNo, dueDate, overdue, garage }) =>
  compose([
    [
      `Hello ${customerName},`,
      overdue
        ? `Your vehicle ${regNo} was due for its service on ${showDate(dueDate)}.`
        : `Your vehicle ${regNo} is due for its next service on ${showDate(dueDate)}.`,
    ],
    [`Please call or visit ${garage.name} to book a time.`],
    [garage.address, garage.phone && `Phone: ${garage.phone}`],
  ]);

export const paymentReminderMessage = ({ customerName, billNo, billDate, balance, garage, url }) =>
  compose([
    [
      `Hello ${customerName},`,
      `A gentle reminder from ${garage.name}: ${formatRupees(balance)} is still pending on bill ${billNo} dated ${showDate(billDate)}.`,
    ],
    [url && `View and pay: ${url}`],
    ['Please ignore this message if you have already paid.'],
  ]);

const rs = (paise) => `${formatRupees(paise).replace('₹', 'Rs')} /-`;

/** One line for each item with its amount, tax included, so the amounts add up to the total. */
function pricedItems(lines) {
  const items = lines.slice(0, MAX_ITEMS).map((line) => {
    const many = line.type === 'part' && line.qty !== 1000;
    return `${line.name}${many ? ` x ${qtyText(line.qty)} ${line.unit}` : ''}  *${rs(line.total)}*`;
  });
  if (lines.length > MAX_ITEMS) items.push(`and ${lines.length - MAX_ITEMS} more items`);
  return items;
}

export const estimateMessage = (job, garage, url) => {
  const vehicle = [job.vehicle?.make, job.vehicle?.model].filter(Boolean).join(' ');
  return compose([
    [
      `Dear ${job.customer_name}, Message from`,
      `*${garage.name}*`,
      garage.phone && `*${garage.phone}*`,
      'Jobcard is created for your vehicle',
      vehicle && `*${vehicle}*`,
      `*Veh. No: ${job.vehicle_reg_no}*`,
      ...pricedItems(job.lines),
      `*Estimate Total: ${rs(job.grand_total)}*`,
      job.advance_total > 0 && `*Advance: ${rs(job.advance_total)}*`,
      job.advance_total > 0 && `*Balance: ${rs(job.grand_total - job.advance_total)}*`,
    ],
    [url ? `See the details and approve: ${url}` : 'Please reply YES to approve, and we will start the work.'],
  ]);
};

export const purchaseOrderMessage = (order, garage) =>
  compose([
    [`Order from *${garage.name}*`, garage.phone && `Phone: ${garage.phone}`],
    order.lines.map((l) => `- ${l.name} x ${qtyText(l.qty)} ${l.unit}`),
    [order.note],
    ['Please confirm the price and when you can send these.'],
  ]);

export const trackMessage = (job, garage, url) =>
  compose([
    [`Hello ${job.customer_name},`, `Follow the work on your vehicle ${job.vehicle_reg_no} at ${garage.name}:`],
    [url],
  ]);

/** `bill` is the job's issued bill, if it has one. Until then the amount is not final. */
export const readyMessage = (job, garage, bill, url) =>
  compose([
    [`Hello ${job.customer_name},`, `Good news! Your vehicle ${job.vehicle_reg_no} is ready to collect from ${garage.name}.`],
    [garage.address, garage.phone && `Phone: ${garage.phone}`],
    ...(bill ? [
      [
        `Bill no: ${bill.bill_no}`,
        `*Total: ${formatRupees(bill.grand_total)}*`,
        bill.paid_total > 0 && `Paid: ${formatRupees(bill.paid_total)}`,
        bill.balance > 0 ? `Balance due: ${formatRupees(bill.balance)}` : 'Fully paid. Thank you!',
      ],
      waysToPay(bill, garage.upi_id),
      billLink(bill, url),
    ] : []),
  ]);
