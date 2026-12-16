import { istDate } from '../../../shared/dates.js';
import { conflict, invalidField, notFound } from '../../lib/errors.js';
import { newToken } from '../../lib/links.js';
import { now } from '../../lib/query.js';

/** How far ahead a visit can be asked for. */
export const BOOK_AHEAD_DAYS = 60;
/** Stops a public booking link being used to fill the garage's list with rubbish. */
export const MAX_WAITING = 50;

const FIELDS = ['id', 'name', 'phone', 'vehicle', 'visit_date', 'visit_time', 'note', 'status', 'created_at'];

function checkDate(date) {
  const today = istDate();
  const last = new Date(Date.parse(today) + BOOK_AHEAD_DAYS * 86_400_000).toISOString().slice(0, 10);
  if (date < today) throw invalidField('visit_date', 'cannot be in the past');
  if (date > last) throw invalidField('visit_date', `cannot be more than ${BOOK_AHEAD_DAYS} days ahead`);
}

/** Requests still waiting for an answer, and visits from today on. */
export async function listAppointments(db, garageId) {
  return db('appointments')
    .where({ garage_id: garageId })
    .where((q) => q.where({ status: 'requested' })
      .orWhere((booked) => booked.where('visit_date', '>=', istDate()).whereNot({ status: 'cancelled' })))
    .orderBy(['visit_date', 'visit_time', 'id'])
    .select(FIELDS);
}

export async function addAppointment(db, garageId, input, status = 'booked') {
  checkDate(input.visit_date);
  const [row] = await db('appointments')
    .insert({ ...input, status, garage_id: garageId, created_at: now() })
    .returning(FIELDS);
  return row;
}

export async function setAppointmentStatus(db, garageId, id, status) {
  const changed = await db('appointments').where({ id, garage_id: garageId }).update({ status });
  if (!changed) throw notFound('Appointment');
  return db('appointments').where({ id, garage_id: garageId }).first(FIELDS);
}

export async function bookingToken(db, garageId) {
  const { booking_token } = await db('garages').where({ id: garageId }).first('booking_token');
  if (booking_token) return booking_token;
  const token = newToken();
  await db('garages').where({ id: garageId }).update({ booking_token: token });
  return token;
}

/** The garage behind a public booking link. */
export async function garageForBooking(db, token) {
  const garage = await db('garages').where({ booking_token: token }).first('id', 'name', 'address', 'phone');
  if (!garage) throw notFound('Booking page');
  return garage;
}

export async function requestAppointment(db, token, input) {
  return db.transaction(async (trx) => {
    const garage = await garageForBooking(trx, token);
    const { total } = await trx('appointments')
      .where({ garage_id: garage.id, status: 'requested' }).count({ total: '*' }).first();
    if (Number(total) >= MAX_WAITING) throw conflict('The garage has too many requests waiting. Please call them.');
    await addAppointment(trx, garage.id, input, 'requested');
  });
}
