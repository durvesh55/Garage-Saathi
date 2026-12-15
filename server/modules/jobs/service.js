import { conflict, invalid, invalidField, notFound } from '../../lib/errors.js';
import { expiredLink, linkExpired, newToken, tokenForSending } from '../../lib/links.js';
import { now, orderFrom, paginate, whereContains } from '../../lib/query.js';
import { estimateMessage, readyMessage } from '../../whatsapp/message.js';
import { loadReference, priceBill, resolveLines } from '../bills/draft.js';
import { insertBill } from '../bills/service.js';

export const JOB_STATUSES = ['open', 'in_progress', 'ready', 'delivered', 'cancelled'];
const ACTIVE = ['open', 'in_progress', 'ready'];

const toSummary = (row) => ({
  id: row.id,
  job_no: row.job_no,
  status: row.status,
  customer_name: row.customer_name,
  vehicle_reg_no: row.vehicle_reg_no,
  complaint: row.complaint,
  promised_date: row.promised_date,
  assigned_to: row.assigned_to,
  assigned_name: row.assigned_name ?? null,
  grand_total: row.grand_total,
  estimate_status: row.estimate_status,
  bill_id: row.bill_id,
  created_at: row.created_at,
});

async function staffNames(db, ids) {
  const rows = await db('users').whereIn('id', ids.filter(Boolean)).select('id', 'name');
  return new Map(rows.map((row) => [row.id, row.name]));
}

export async function listJobs(db, garageId, { q, status, assigned_to, vehicle_id, sort, ...paging }) {
  const query = db('jobs').where({ garage_id: garageId });
  if (status === 'active') query.whereIn('status', ACTIVE);
  else if (status) query.where({ status });
  if (assigned_to) query.where({ assigned_to });
  if (vehicle_id) query.where({ vehicle_id });
  whereContains(query, ['customer_name', 'vehicle_reg_no', 'complaint'], q);
  const { rows, ...page } = await paginate(
    query, paging, orderFrom(sort, [{ column: 'id', order: 'desc' }])
  );
  const names = await staffNames(db, rows.map((r) => r.assigned_to));
  return {
    jobs: rows.map((row) => toSummary({ ...row, assigned_name: names.get(row.assigned_to) })),
    ...page,
  };
}

/** How many jobs are at each stage, for the board and the dashboard. */
export async function countJobs(db, garageId) {
  const rows = await db('jobs')
    .where({ garage_id: garageId }).whereIn('status', ACTIVE)
    .groupBy('status').select('status').count({ total: '*' });
  return Object.fromEntries(
    ACTIVE.map((status) => [status, Number(rows.find((r) => r.status === status)?.total ?? 0)])
  );
}

export async function getJob(db, garageId, id, { lock = false } = {}) {
  const query = db('jobs').where({ garage_id: garageId, id });
  if (lock) query.forUpdate();
  const row = await query.first();
  if (!row) throw notFound('Job card');

  const customer = await db('customers').where({ id: row.customer_id }).first('id', 'name', 'whatsapp', 'state_code');
  const vehicle = await db('vehicles').where({ id: row.vehicle_id }).first('id', 'reg_no', 'make', 'model');
  const names = await staffNames(db, [row.assigned_to]);
  const bill = row.bill_id
    ? await db('bills').where({ id: row.bill_id, deleted_at: null }).whereNot({ status: 'cancelled' })
        .first('id', 'bill_no', 'status')
    : null;
  const events = await db('job_events')
    .leftJoin('users', 'users.id', 'job_events.user_id')
    .where({ job_id: id })
    .orderBy('job_events.id')
    .select('job_events.id', 'action', 'job_events.created_at', 'users.name as user_name');
  const { garage_id, public_token, bill_id, ...job } = row;
  return {
    ...job,
    assigned_name: names.get(row.assigned_to) ?? null,
    lines: JSON.parse(row.lines),
    totals: JSON.parse(row.totals),
    customer,
    vehicle,
    bill: bill ?? null,
    events,
  };
}

const logEvent = (trx, garageId, jobId, userId, action) =>
  trx('job_events').insert({
    garage_id: garageId, job_id: jobId, user_id: userId, action, created_at: now(),
  });

/** What the customer agrees to. If this changes, an earlier answer no longer counts. */
const agreedPart = ({ lines, grand_total }) =>
  JSON.stringify([grand_total, lines.map((l) => [l.name, l.qty, l.unit_price, l.gst_rate, l.total])]);

async function buildJob(trx, garageId, input, existing) {
  const garage = await trx('garages').where({ id: garageId }).first();
  const customer = await loadReference(
    trx, garageId, 'customers', input.customer_id,
    existing?.customer_id === input.customer_id, 'customer_id'
  );
  const vehicle = await loadReference(
    trx, garageId, 'vehicles', input.vehicle_id,
    existing?.vehicle_id === input.vehicle_id, 'vehicle_id'
  );
  if (vehicle.customer_id !== customer.id) {
    throw invalidField('vehicle_id', 'does not belong to this customer');
  }
  if (input.assigned_to) {
    const staff = await trx('users').where({ id: input.assigned_to, garage_id: garageId }).first('active');
    if (!staff || (!staff.active && existing?.assigned_to !== input.assigned_to)) {
      throw invalidField('assigned_to', 'not found');
    }
  }
  const { lines: inputLines, ...details } = input;
  const { totals, lines } = priceBill({
    garage, customer, supply_override: null, discount_type: 'none', discount_value: 0,
    lines: await resolveLines(trx, garage, inputLines, existing),
  });
  return {
    ...details,
    customer_name: customer.name,
    vehicle_reg_no: vehicle.reg_no,
    lines,
    totals,
    grand_total: totals.grand_total,
  };
}

const toRow = (job) => ({
  ...job, lines: JSON.stringify(job.lines), totals: JSON.stringify(job.totals), updated_at: now(),
});

export async function createJob(db, ctx, input) {
  return db.transaction(async (trx) => {
    const job = await buildJob(trx, ctx.garageId, input);
    const { last } = await trx('jobs').where({ garage_id: ctx.garageId }).max({ last: 'job_no' }).first();
    const [{ id }] = await trx('jobs')
      .insert({
        ...toRow(job),
        garage_id: ctx.garageId,
        job_no: Number(last ?? 0) + 1,
        public_token: newToken(),
        public_token_at: now(),
        created_by: ctx.userId,
        created_at: now(),
      })
      .returning('id');
    await logEvent(trx, ctx.garageId, id, ctx.userId, 'created');
    return getJob(trx, ctx.garageId, id);
  });
}

export async function updateJob(db, ctx, id, input) {
  return db.transaction(async (trx) => {
    const before = await getJob(trx, ctx.garageId, id, { lock: true });
    const job = await buildJob(trx, ctx.garageId, input, before);
    const row = toRow(job);
    if (agreedPart(job) !== agreedPart(before)) {
      if (before.bill) throw conflict('This job is already billed. Change the bill instead.');
      row.estimate_version = before.estimate_version + 1;
      row.estimate_status = 'none';
    }
    await trx('jobs').where({ id, garage_id: ctx.garageId }).update(row);
    await logEvent(trx, ctx.garageId, id, ctx.userId, 'updated');
    return getJob(trx, ctx.garageId, id);
  });
}

export async function setJobStatus(db, ctx, id, status) {
  return db.transaction(async (trx) => {
    const job = await getJob(trx, ctx.garageId, id, { lock: true });
    if (job.status !== status) {
      if (status === 'cancelled' && job.bill) throw conflict('This job has a bill. Cancel or delete the bill first.');
      await trx('jobs').where({ id, garage_id: ctx.garageId }).update({ status, updated_at: now() });
      await logEvent(trx, ctx.garageId, id, ctx.userId, `status_${status}`);
    }
    return getJob(trx, ctx.garageId, id);
  });
}

/** Records an answer the customer gave in person, by phone or in a reply. */
export async function recordDecision(db, ctx, id, decision) {
  return db.transaction(async (trx) => {
    const job = await getJob(trx, ctx.garageId, id, { lock: true });
    if (!job.lines.length) throw invalid('Add parts or labour to the estimate first');
    await trx('jobs').where({ id, garage_id: ctx.garageId }).update({ estimate_status: decision, updated_at: now() });
    await logEvent(trx, ctx.garageId, id, ctx.userId, `staff_${decision}`);
    return getJob(trx, ctx.garageId, id);
  });
}

/** Turns the job's parts and labour into a draft bill. */
export async function billJob(db, ctx, id) {
  return db.transaction(async (trx) => {
    const job = await getJob(trx, ctx.garageId, id, { lock: true });
    if (job.bill) throw conflict('This job already has a bill');
    if (job.status === 'cancelled') throw conflict('This job is cancelled');
    if (!job.lines.length) throw invalid('Add parts or labour first');
    if (job.estimate_status === 'declined') {
      throw conflict('The customer declined this estimate. Change it or record their approval first.');
    }
    const bill = await insertBill(trx, ctx, {
      customer_id: job.customer_id,
      vehicle_id: job.vehicle_id,
      supply_override: null,
      discount_type: 'none',
      discount_value: 0,
      notes: '',
      lines: job.lines,
    }, job);
    await trx('jobs').where({ id, garage_id: ctx.garageId }).update({ bill_id: bill.id, updated_at: now() });
    await logEvent(trx, ctx.garageId, id, ctx.userId, 'billed');
    return bill;
  });
}

export async function messageCustomer(db, config, sender, ctx, id, kind) {
  const job = await getJob(db, ctx.garageId, id);
  const garage = await db('garages').where({ id: ctx.garageId }).first();
  let text;
  if (kind === 'ready') {
    if (job.status !== 'ready') throw conflict('Mark the job ready first');
    text = readyMessage(job, garage);
  } else {
    if (!job.lines.length) throw invalid('Add parts or labour to the estimate first');
    const public_token = await tokenForSending(db, config, {
      table: 'jobs', garageId: ctx.garageId, id, fallback: 'created_at',
    });
    const url = config.publicBaseUrl && `${config.publicBaseUrl}/#/estimate/${public_token}`;
    text = estimateMessage(job, garage, url);
  }
  const result = await sender.send({ to: job.customer.whatsapp, text });
  if (kind === 'estimate' && job.estimate_status !== 'approved') {
    await db('jobs').where({ id, garage_id: ctx.garageId }).update({ estimate_status: 'sent', updated_at: now() });
  }
  await logEvent(db, ctx.garageId, id, ctx.userId, `${kind}_sent`);
  return result;
}

/** What a customer sees when they open their estimate link. */
export async function getPublicEstimate(db, config, token) {
  const row = await db('jobs').where({ public_token: token }).first();
  if (!row || row.status === 'cancelled') throw notFound('Estimate');
  if (linkExpired(config, row.public_token_at ?? row.created_at)) throw expiredLink();
  if (row.estimate_status === 'none') {
    throw conflict('The garage is changing this estimate. They will send you a new message.');
  }
  const garage = await db('garages').where({ id: row.garage_id }).first('name', 'address', 'phone');
  return {
    garage,
    customer_name: row.customer_name,
    vehicle_reg_no: row.vehicle_reg_no,
    complaint: row.complaint,
    status: row.estimate_status,
    version: row.estimate_version,
    lines: JSON.parse(row.lines).map(({ name, type, qty, unit, unit_price, gross }) => ({
      name, type, qty, unit, unit_price, gross,
    })),
    totals: JSON.parse(row.totals),
  };
}

export async function decideEstimate(db, config, token, { decision, version }) {
  return db.transaction(async (trx) => {
    await getPublicEstimate(trx, config, token);
    // The version check means nobody can approve a price they were not shown.
    const changed = await trx('jobs')
      .where({ public_token: token, estimate_status: 'sent', estimate_version: version })
      .update({ estimate_status: decision, updated_at: now() });
    if (!changed) throw conflict('This estimate has changed or was already answered. Please reload the page.');
    const { id, garage_id } = await trx('jobs').where({ public_token: token }).first('id', 'garage_id');
    await logEvent(trx, garage_id, id, null, `customer_${decision}`);
    return getPublicEstimate(trx, config, token);
  });
}
