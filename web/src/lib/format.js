export { formatRupees as money } from '../../../shared/money.js';

const day = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
});
const dayTime = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
});

export const showDate = (iso) => (iso ? day.format(new Date(iso)) : '');
export const showTime = (iso) => dayTime.format(new Date(iso));

/** 919876543210 -> "98765 43210" */
export const showPhone = (number) => `${number.slice(2, 7)} ${number.slice(7)}`;

export const STATUS = {
  draft: 'Draft', pending: 'Pending', partially_paid: 'Part paid', paid: 'Paid', cancelled: 'Cancelled',
};
export const METHODS = { upi: 'UPI', cash: 'Cash', card: 'Card', bank: 'Bank transfer', other: 'Other' };
export const ROLES = { owner: 'Owner', manager: 'Manager', technician: 'Technician' };
