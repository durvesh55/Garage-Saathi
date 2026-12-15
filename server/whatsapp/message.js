import { qtyText } from '../../shared/decimal.js';
import { formatRupees } from '../../shared/money.js';
import { showDate } from '../lib/format.js';

const MAX_ITEMS = 15; // keeps long bills readable

/** The text a customer receives. `pdfUrl` is null until the app has a public address. */
export function billMessage(bill, pdfUrl) {
  const items = bill.lines.slice(0, MAX_ITEMS).map((line) =>
    line.type === 'part' ? `- ${line.name} x ${qtyText(line.qty)} ${line.unit}` : `- ${line.name}`
  );
  if (bill.lines.length > MAX_ITEMS) items.push(`- and ${bill.lines.length - MAX_ITEMS} more`);

  const sections = [
    [`Hello ${bill.customer.name},`, `Here is your bill from ${bill.garage.name}.`],
    [
      `Bill no: ${bill.bill_no}`,
      `Date: ${showDate(bill.bill_date)}`,
      bill.vehicle && `Vehicle: ${bill.vehicle.reg_no}`,
    ],
    items,
    [
      `*Total: ${formatRupees(bill.grand_total)}*`,
      bill.paid_total > 0 && `Paid: ${formatRupees(bill.paid_total)}`,
      bill.balance > 0 ? `Balance due: ${formatRupees(bill.balance)}` : 'Fully paid. Thank you!',
    ],
    [pdfUrl && `View or download the bill: ${pdfUrl}`],
  ];
  return sections
    .map((lines) => lines.filter(Boolean).join('\n'))
    .filter(Boolean)
    .join('\n\n');
}
