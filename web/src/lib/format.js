export { formatRupees as money } from '../../../shared/money.js';

import { lang } from './i18n.js';

const locale = lang === 'hi' ? 'hi-IN' : 'en-IN';
const day = new Intl.DateTimeFormat(locale, {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
});
// Customers get English messages from the app, so their dates are English too.
const englishDay = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
});
export const englishDate = (iso) => englishDay.format(new Date(iso));
const dayTime = new Intl.DateTimeFormat(locale, {
  day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
});

export const showDate = (iso) => (iso ? day.format(new Date(iso)) : '');
export const showTime = (iso) => dayTime.format(new Date(iso));

/** 919876543210 -> "98765 43210". A counter sale has no number. */
export const showPhone = (number) => (number ? `${number.slice(2, 7)} ${number.slice(7)}` : '');

/** MH12AB1234 -> "MH 12 AB 1234" */
export const showRegNo = (regNo) =>
  regNo.replace(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{4})$/, '$1 $2 $3 $4').replace('  ', ' ');

export const STATUS = {
  draft: 'Draft', pending: 'Pending', partially_paid: 'Part paid', paid: 'Paid', cancelled: 'Cancelled',
};
export const JOB_STATUS = {
  open: 'Waiting', in_progress: 'In progress', ready: 'Ready', delivered: 'Delivered', cancelled: 'Cancelled',
};
export const ESTIMATE = {
  none: 'No estimate sent', sent: 'Waiting for customer', approved: 'Approved', declined: 'Declined',
};
export const METHODS = { upi: 'UPI', cash: 'Cash', card: 'Card', bank: 'Bank transfer', other: 'Other' };
export const ROLES = { owner: 'Owner', manager: 'Manager', technician: 'Technician' };
