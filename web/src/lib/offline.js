// Lets the app work without internet. Screens keep calling get, post and the rest as usual:
//   - what they load is copied to the phone, and shown again when the server cannot be reached
//   - new customers, vehicles, job cards and draft bills wait on the phone and upload later
// Everything else (issuing bills, payments, stock, messages) needs the server and says so.
//
// A waiting entry has a negative number as its ID until the server gives it a real one. No browser
// code is used directly, so the tests can run this file with a pretend server.

import { isValidGstin } from '../../../shared/gstin.js';
import { normalizeIndianMobile } from '../../../shared/phone.js';

export class ApiError extends Error {
  constructor(status, { message, fields, code } = {}) {
    super(message ?? 'Something went wrong. Please try again.');
    this.status = status;
    this.fields = fields ?? {};
    this.code = code;
  }
}

const DAY = 86_400_000;
export const KEEP_DAYS = 14; // as long as a sign-in lasts
const LIST_PAGES = 25; // of 200, for searching customers and the price book offline
const LISTS_EVERY = 10 * 60_000;
const NO_REPLY = 'Cannot reach the server. Check your connection and try again.';
const NEEDS_INTERNET = 'No internet. You can still add customers, job cards and draft bills. Everything else needs a connection.';
const NOT_SAVED = 'No internet, and this page has not been saved on this phone yet.';
const NOT_UPLOADED = 'This is saved on your phone but not uploaded yet. Do this once it has uploaded.';

// Staff accounts and other branches are never copied to the phone.
const COPIED = /^\/(customers|vehicles|items|jobs|bills|appointments|dashboard|reminders|cashbook|suppliers|purchases|orders|reports)\b/;

const CREATES = [
  ['walk-in', /^\/customers\/walk-in$/, 'customer'],
  ['customer', /^\/customers$/, 'customer'],
  ['vehicle', /^\/customers\/(-?\d+)\/vehicles$/, 'vehicle'],
  ['job', /^\/jobs$/, 'job'],
  ['bill', /^\/bills$/, 'bill'],
];

export function toQuery(values) {
  const used = Object.entries(values).filter(([, value]) => value !== '' && value != null);
  return used.length ? `?${new URLSearchParams(used)}` : '';
}

// ---- The same checks the server makes, so mistakes show while the customer is still there ----

function refuse(field, message) {
  throw new ApiError(400, { message: `${field}: ${message}`, fields: { [field]: message } });
}

function checkVehicle(input, prefix = '') {
  const reg_no = String(input.reg_no ?? '').replace(/[\s-]/g, '').toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(reg_no)) refuse(`${prefix}reg_no`, 'must be a registration number like MH12AB1234');
  return { reg_no, make: (input.make ?? '').trim(), model: (input.model ?? '').trim() };
}

function checkCustomer(input) {
  const name = (input.name ?? '').trim();
  if (!name) refuse('name', 'is required');
  const whatsapp = normalizeIndianMobile(input.whatsapp);
  if (!whatsapp) refuse('whatsapp', 'must be a 10-digit Indian mobile number');
  const gstin = (input.gstin ?? '').trim().toUpperCase() || null;
  if (gstin && !isValidGstin(gstin)) refuse('gstin', 'is not a valid GSTIN');
  const state_code = input.state_code || null;
  if (gstin && state_code && state_code !== gstin.slice(0, 2)) refuse('state_code', 'does not match the GSTIN');
  return { name, whatsapp, gstin, state_code: gstin ? gstin.slice(0, 2) : state_code };
}

// ---- Searching the saved lists the way the server does ----

const has = (text, q) => String(text ?? '').toLowerCase().includes(q);

export function searchCustomers(rows, q) {
  const words = (q ?? '').trim().toLowerCase();
  const compact = words.replace(/[\s-]/g, '');
  return rows.filter((c) => !c.walk_in && (!words || has(c.name, words)
    || (compact && (has(c.whatsapp, compact) || c.vehicles.some((v) => has(v.reg_no, compact))))));
}

function compareBy(sort) {
  const key = (sort || 'name').replace('-', '');
  const sign = sort?.startsWith('-') ? -1 : 1;
  return (a, b) => sign * (typeof a[key] === 'number' ? a[key] - b[key] : String(a[key] ?? '').localeCompare(String(b[key] ?? '')));
}

const pageOf = (rows, { page = 1, limit = 50 }) => ({
  rows: rows.slice((page - 1) * limit, page * limit), total: rows.length, page: Number(page), limit: Number(limit),
});

/**
 * store: see offline-store.js. send(method, path, body, { headers, signal }) makes the request, and
 * rejects when there is no reply. exclusive(work) runs one piece of work at a time, across tabs.
 */
export function createOffline({
  store, send, exclusive = oneAtATime(), now = Date.now, patience = 8000, uploadLimit = 20_000,
  random = (bytes) => crypto.getRandomValues(bytes),
}) {
  let scope = null; // "user:branch", once signed in
  let online = true;
  let onSignedOut = () => {};
  let listsAt = 0;
  let lastId = 0;
  let status = { online: true, waiting: 0, failed: 0, elsewhere: 0 };
  const watchers = new Set();
  const reconnects = new Set();
  const uploads = new Set();
  const fromPhone = new WeakSet();

  const emit = (changes) => {
    if (Object.keys(changes).every((key) => status[key] === changes[key])) return;
    status = { ...status, ...changes };
    watchers.forEach((watch) => watch(status));
  };
  function setOnline(next) {
    if (next === online) return;
    online = next;
    emit({ online });
    if (!online) return;
    reconnects.forEach((run) => run());
    if (scope) { sync(); saveLists(); }
  }
  /** Storage can be blocked or full. Reading then finds nothing, and the app works as if online-only. */
  const quietly = (promise, fallback) => promise.catch(() => fallback);
  const userOf = (text) => `${text.split(':')[0]}:`;

  // ---- Requests ----

  /** `anyScope` is for finding out who is signed in. Everything else must match who this tab shows. */
  async function request(method, path, body, { headers, limit, anyScope = path.startsWith('/auth/') } = {}) {
    if (scope && !anyScope) headers = { ...headers, 'x-entry-scope': scope };
    const stop = new AbortController();
    const timer = limit && setTimeout(() => stop.abort(), limit);
    let reply;
    try {
      reply = await send(method, path, body, { headers, signal: stop.signal });
    } catch {
      setOnline(false);
      throw new ApiError(0, { message: NO_REPLY });
    } finally {
      clearTimeout(timer);
    }
    setOnline(true);
    if (reply.ok) return reply.data;
    if (reply.status === 401 && !path.startsWith('/auth/')) {
      await forget();
      onSignedOut();
    }
    throw new ApiError(reply.status, reply.data?.error);
  }

  async function ping() {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), patience / 2);
    try {
      return (await send('GET', '/health', undefined, { signal: stop.signal })).ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Looks for the server again. Called every few seconds while it cannot be reached. */
  async function check() {
    if (!online && (await ping())) setOnline(true);
    return online;
  }

  /**
   * Loads from the server. On a connection too weak to answer, it gives up when there is a saved
   * copy to show, but only after a second, tiny request fails too: a slow report is not "offline".
   */
  async function load(path, hasCopy, options) {
    if (!hasCopy) return request('GET', path, undefined, options);
    if (!online) throw new ApiError(0, { message: NO_REPLY });
    let timer;
    const reply = request('GET', path, undefined, options);
    const tooSlow = new Promise((resolve) => { timer = setTimeout(resolve, patience, 'slow'); });
    try {
      if ((await Promise.race([reply, tooSlow])) !== 'slow') return await reply;
    } finally {
      clearTimeout(timer);
    }
    reply.catch(() => {});
    if (await ping()) return reply;
    setOnline(false);
    throw new ApiError(0, { message: NO_REPLY });
  }

  // ---- Who is signed in ----

  async function loadSession() {
    const saved = await quietly(store.read('session', 'current'));
    if (saved?.signedOut) {
      // Signed out without internet, so the server has not heard about it yet.
      await request('POST', '/auth/logout', undefined, { limit: patience });
      await quietly(store.write([['session', 'current', undefined]]));
    }
    const usable = saved?.data && now() - saved.at < KEEP_DAYS * DAY;
    let data;
    try {
      const { user } = await load('/auth/me', usable);
      const settings = await load('/settings', usable, { anyScope: true });
      data = { user, settings };
    } catch (error) {
      if (error.status === 401) await forget();
      if (error.status !== 0 || !usable) throw error;
      data = saved.data;
      await enter(data);
      return data;
    }
    await enter(data);
    await quietly(store.write([['session', 'current', { data, at: now() }]]));
    sync();
    saveLists();
    return data;
  }

  async function enter({ user, settings }) {
    const next = `${user.id}:${settings.branch_id}`;
    if (next !== scope) listsAt = 0;
    scope = next;
    await count();
  }

  /** The sign-in ended. Copies go, but entries that have not uploaded wait for the same person. */
  async function forget() {
    scope = null;
    await quietly(store.clear('copies', ''));
    await quietly(store.write([['session', 'current', undefined]]));
    emit({ waiting: 0, failed: 0, elsewhere: 0 });
  }

  /** Call after signing in, so an earlier offline sign-out does not end the new sign-in. */
  const signedIn = () => quietly(store.write([['session', 'current', undefined]]));

  /** Removes everything of this person's from the phone, including entries that have not uploaded. */
  async function signOut() {
    const user = scope && userOf(scope);
    if (user) {
      await exclusive(async () => {
        await store.clear('entries', user);
        await store.clear('ids', user);
      }).catch(() => {});
    }
    await forget();
    try {
      await request('POST', '/auth/logout', undefined, { limit: patience });
    } catch (error) {
      if (error.status === 0) await quietly(store.write([['session', 'current', { signedOut: true, at: now() }]]));
    }
  }

  // ---- Copies ----

  const copyKey = (path) => `${scope}|${path}`;
  const keepCopy = (path, data) => quietly(store.write([['copies', copyKey(path), { data, at: now() }]]));
  async function readCopy(path) {
    const copy = await quietly(store.read('copies', copyKey(path)));
    return copy && now() - copy.at < KEEP_DAYS * DAY ? copy.data : undefined;
  }

  /** Copies the customers and price book, so they can be searched while making a job card offline. */
  async function saveLists() {
    if (!scope || !online || now() - listsAt < LISTS_EVERY) return;
    listsAt = now();
    const mine = scope;
    const all = async (path, name) => {
      const rows = [];
      for (let page = 1; page <= LIST_PAGES; page++) {
        const data = await request('GET', path + toQuery({ limit: 200, page }));
        rows.push(...data[name]);
        if (rows.length >= data.total || !data[name].length) break;
      }
      if (scope === mine) await keepCopy(`list:${name}`, rows);
    };
    try {
      await all('/customers', 'customers');
      await all('/items', 'items');
      // The first page of Jobs and Bills, asked for exactly as those screens do, and the staff list.
      for (const path of ['/jobs?status=active&page=1&limit=50', '/bills?page=1', '/jobs/staff']) {
        const data = await request('GET', path);
        if (scope === mine) await keepCopy(path, data);
      }
    } catch {
      listsAt = 0; // try again next time
    }
  }

  // ---- Entries waiting to upload ----

  const entryKey = (id) => `${scope}|${-id}`;
  const listEntries = (of = scope) => quietly(store.list('entries', `${of}|`), []);
  const findEntry = async (id) => (await listEntries()).find((entry) => entry.id === id);

  async function count() {
    if (!scope) return;
    const [mine, all] = [await listEntries(), await quietly(store.list('entries', userOf(scope)), [])];
    emit({
      waiting: mine.length, failed: mine.filter((entry) => entry.error).length, elsewhere: all.length - mine.length,
    });
  }

  function newId() {
    lastId = Math.max(lastId + 1, now() * 1000 + (random(new Uint16Array(1))[0] % 1000));
    return -lastId;
  }
  const newKey = () => [...random(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const headersFor = (key) => ({ 'x-entry-key': key });

  const realId = async (id) => (id < 0 ? (await quietly(store.read('ids', `${scope}|${-id}`))) ?? id : id);
  const idIn = (path) => Number(/\/(-\d+)(?=\/|$|\?)/.exec(path)?.[1] ?? 0);
  async function realPath(path) {
    const id = idIn(path);
    return id ? path.replace(`/${id}`, `/${await realId(id)}`) : path;
  }
  async function realBody(body) {
    if (!body || typeof body !== 'object') return body;
    const result = { ...body };
    for (const field of ['customer_id', 'vehicle_id']) if (result[field] < 0) result[field] = await realId(result[field]);
    return result;
  }
  const waitsFor = (path, body) => idIn(path) || [body?.customer_id, body?.vehicle_id].find((id) => id < 0) || 0;

  /** The customer as screens expect them, with vehicles that are still waiting to upload. */
  async function customerOnPhone(id, entries) {
    entries ??= await listEntries();
    const entry = entries.find((e) => e.id === id && ['customer', 'walk-in'].includes(e.kind));
    const customer = entry
      ? { ...entry.body, id, owed: 0, last_bill: null, walk_in: entry.kind === 'walk-in' }
      : (await readCopy(`/customers/${id}`))?.customer ?? ((await readCopy('list:customers')) ?? []).find((c) => c.id === id);
    return customer && withVehicles(customer, entries);
  }
  function withVehicles(customer, entries) {
    const extra = entries.filter((e) => e.kind === 'vehicle' && e.customer_id === customer.id).map((e) => ({ ...e.body, id: e.id }));
    return extra.length ? { ...customer, vehicles: [...(customer.vehicles ?? []), ...extra] } : customer;
  }

  async function assertRegNoFree(regNo, exceptId) {
    const entries = await listEntries();
    const waiting = entries.flatMap((e) => (e.kind === 'vehicle' ? [{ ...e.body, id: e.id }] : e.body.vehicles ?? []));
    const saved = ((await readCopy('list:customers')) ?? []).flatMap((c) => c.vehicles);
    if ([...waiting, ...saved].some((v) => v.reg_no === regNo && v.id !== exceptId)) {
      throw new ApiError(409, { message: `Vehicle ${regNo} is already saved under a customer` });
    }
  }

  async function describe(kind, body, customerId) {
    if (kind === 'walk-in') return 'Counter sale';
    if (kind === 'customer') return [body.name, ...body.vehicles.map((v) => v.reg_no)].join(' · ');
    const customer = await customerOnPhone(customerId ?? body.customer_id);
    const vehicle = kind === 'vehicle' ? body : customer?.vehicles.find((v) => v.id === body.vehicle_id);
    return [customer?.name, vehicle?.reg_no].filter(Boolean).join(' · ');
  }

  async function addEntry(kind, path, body, key, tried) {
    const id = newId();
    const entry = { id, kind, key, path, at: now(), tried, edited: false, error: null };
    if (kind === 'walk-in') {
      const existing = (await listEntries()).find((e) => e.kind === 'walk-in');
      if (existing) return existing;
      entry.body = { name: 'Counter sale', whatsapp: '', gstin: null, state_code: null, vehicles: [] };
    } else if (kind === 'customer') {
      const vehicles = (body.vehicles ?? []).map((v, i) => ({ ...checkVehicle(v, `vehicles.${i}.`), id: newId() }));
      entry.body = { ...checkCustomer(body), vehicles };
      for (const vehicle of vehicles) if (!tried) await assertRegNoFree(vehicle.reg_no);
    } else if (kind === 'vehicle') {
      entry.customer_id = Number(CREATES[2][1].exec(path)[1]);
      entry.body = checkVehicle(body);
      if (!tried) await assertRegNoFree(entry.body.reg_no);
    } else {
      entry.body = body;
    }
    entry.label = await describe(kind, entry.body, entry.customer_id);
    await store.write([['entries', entryKey(id), entry]]); // a failure here must reach the person
    await count();
    return entry;
  }

  async function toRecord(entry) {
    if (['customer', 'walk-in'].includes(entry.kind)) return { customer: await customerOnPhone(entry.id) };
    if (entry.kind === 'vehicle') return { vehicle: { ...entry.body, id: entry.id } };
    const customer = await customerOnPhone(entry.body.customer_id);
    const vehicle = customer?.vehicles.find((v) => v.id === entry.body.vehicle_id) ?? null;
    const shared = { ...entry.body, id: entry.id, customer: customer ?? { name: entry.label, whatsapp: '' }, vehicle };
    return entry.kind === 'job'
      ? { job: { ...shared, status: 'open', estimate_status: 'none', assigned_name: null } }
      : { bill: { ...shared, status: 'draft' } };
  }

  /** What the server is sent. Vehicles lose the numbers only this phone knows. */
  const toSend = ({ kind, body }) =>
    kind === 'walk-in' ? undefined
    : kind === 'customer' ? { ...body, vehicles: body.vehicles.map(({ id, ...vehicle }) => vehicle) }
    : body;

  /** An entry with the numbers it refers to changed by `swap`. */
  function withIds(entry, swap) {
    if (entry.kind === 'vehicle') {
      const customer_id = swap(entry.customer_id);
      return { ...entry, customer_id, path: `/customers/${customer_id}/vehicles` };
    }
    if (!entry.body.customer_id) return entry;
    const { customer_id, vehicle_id } = entry.body;
    return { ...entry, body: { ...entry.body, customer_id: swap(customer_id), vehicle_id: swap(vehicle_id) } };
  }

  /** Uploads one entry. Returns "done", "wait" (for its customer), "failed" or "stop". */
  async function upload(entry) {
    const path = await realPath(entry.path);
    const body = await realBody(toSend(entry));
    if (waitsFor(path, body)) return 'wait';
    const name = CREATES.find(([kind]) => kind === entry.kind)[2];
    try {
      // Marked first: if the app closes before the reply, the server may already have it.
      if (!entry.tried) await store.write([['entries', entryKey(entry.id), { ...entry, tried: true }]]);
      const reply = await request('POST', path, body, { headers: headersFor(entry.key), limit: uploadLimit });
      let record = reply[name];
      if (reply.repeated && entry.edited) {
        // An earlier try did arrive, so the server has the older version. Send the changes too.
        if (['job', 'bill'].includes(entry.kind)) {
          record = (await request('PUT', `${entry.path}/${record.id}`, body, { limit: uploadLimit }))[name];
        } else if (entry.kind === 'customer') {
          const { vehicles: _vehicles, ...details } = body;
          record = (await request('PATCH', `/customers/${record.id}`, details, { limit: uploadLimit })).customer;
        } else if (entry.kind === 'vehicle') {
          record = (await request('PATCH', `/vehicles/${record.id}`, body, { limit: uploadLimit })).vehicle;
        }
      }
      const ids = [[entry.id, record.id]];
      if (entry.kind === 'customer') {
        entry.body.vehicles.forEach((vehicle, i) => {
          const saved = record.vehicles.find((v) => v.reg_no === vehicle.reg_no) ?? record.vehicles[i];
          if (saved) ids.push([vehicle.id, saved.id]);
        });
      }
      const swap = (id) => ids.find(([local]) => local === id)?.[1] ?? id;
      const others = (await listEntries()).filter((e) => e.id !== entry.id);
      await store.write([
        ...ids.map(([local, real]) => ['ids', `${scope}|${-local}`, real]),
        ...others.map((e) => ['entries', entryKey(e.id), withIds(e, swap)]), // they may use this one
        ['entries', entryKey(entry.id), undefined],
      ]);
      return 'done';
    } catch (error) {
      if (!(error instanceof ApiError)) return 'stop'; // the phone's storage failed
      if (error.status === 0 || error.status === 401 || error.status === 429 || error.code === 'wrong_scope') return 'stop';
      const again = error.status >= 500; // the server's fault, so it is tried again by itself
      if (!again) await quietly(store.write([['entries', entryKey(entry.id), { ...entry, tried: true, error: error.message }]]));
      return again ? 'wait' : 'failed';
    }
  }

  let syncing = null;
  /** Uploads what is waiting, oldest first. Entries the server refused wait to be corrected. */
  function sync() {
    syncing ??= (async () => {
      const mine = scope;
      let done = 0;
      const skipped = new Set();
      while (scope && scope === mine) {
        // One at a time, and read afresh, so an entry being edited is never sent half-changed.
        const result = await exclusive(async () => {
          const next = (await listEntries()).find((e) => !e.error && !skipped.has(e.id));
          if (!next || scope !== mine) return null;
          const outcome = await upload(next);
          if (outcome === 'done') {
            done += 1;
            skipped.clear(); // something skipped may have been waiting for this
          } else skipped.add(next.id);
          return outcome;
        });
        if (!result || result === 'stop') break;
      }
      await count();
      if (done) uploads.forEach((tell) => tell(done));
    })().catch(() => {}).finally(() => { syncing = null; });
    return syncing;
  }

  /** Changes an entry that has not uploaded. Resolves to null if it uploaded in the meantime. */
  async function editEntry(id, change) {
    const result = await exclusive(async () => {
      const entries = await listEntries();
      const entry = entries.find((e) => e.id === id || e.body.vehicles?.some((v) => v.id === id));
      if (!entry) return null;
      const next = { ...entry, body: await change(entry), error: null, edited: entry.edited || entry.tried };
      next.label = await describe(next.kind, next.body, next.customer_id);
      await store.write([['entries', entryKey(entry.id), next]]);
      return next;
    });
    await count();
    if (result && online) sync();
    return result;
  }

  async function removeEntry(id) {
    await exclusive(async () => {
      const entries = await listEntries();
      const entry = entries.find((e) => e.id === id);
      if (!entry) return;
      const ids = [id, ...(entry.body.vehicles ?? []).map((v) => v.id)];
      if (entries.some((e) => ids.includes(e.customer_id) || ids.includes(e.body.customer_id) || ids.includes(e.body.vehicle_id))) {
        throw new ApiError(409, { message: 'Another waiting entry uses this one. Change or delete that first.' });
      }
      await store.write([['entries', entryKey(id), undefined]]);
    });
    await count();
  }

  /** Tries an entry the server refused once more, such as after fixing the price book. */
  const retryEntry = (id) => editEntry(id, (entry) => entry.body);

  // ---- What screens call ----

  async function get(path, query = {}) {
    if (!scope || !COPIED.test(path)) return request('GET', path + toQuery(query));
    path = await realPath(path);
    const localId = idIn(path);
    if (localId) {
      const entry = await findEntry(localId);
      if (!entry) throw new ApiError(404, { message: 'This entry is no longer on this phone' });
      return toRecord(entry);
    }
    const full = path + toQuery(query);
    const mine = scope;
    const copy = await offlineCopy(path, query, full);
    try {
      const data = await load(full, copy !== undefined);
      if (scope === mine) await keepCopy(full, data);
      return await addWaitingVehicles(path, data);
    } catch (error) {
      if (error.status !== 0) throw error;
      if (copy === undefined) throw new ApiError(0, { message: NOT_SAVED });
      fromPhone.add(copy);
      return copy;
    }
  }

  async function addWaitingVehicles(path, data) {
    return data?.customer && /^\/customers\/\d+$/.test(path) && status.waiting
      ? { ...data, customer: withVehicles(data.customer, await listEntries()) }
      : data;
  }

  async function offlineCopy(path, query, full) {
    if (path === '/customers') {
      const saved = await readCopy('list:customers');
      if (saved) {
        const entries = await listEntries();
        const added = await Promise.all(entries.filter((e) => e.kind === 'customer').map((e) => customerOnPhone(e.id, entries)));
        const all = [...added, ...saved.map((c) => withVehicles(c, entries))].sort(compareBy('name'));
        const { rows, ...page } = pageOf(searchCustomers(all, query.q), query);
        return { customers: rows, ...page };
      }
    }
    if (path === '/items' && !query.include_inactive) {
      const saved = await readCopy('list:items');
      if (saved) {
        const q = (query.q ?? '').trim().toLowerCase();
        const found = saved.filter((i) => (!q || has(i.name, q)) && (!query.type || i.type === query.type));
        const { rows, ...page } = pageOf(found.sort(compareBy(query.sort)), query);
        return { items: rows, ...page };
      }
    }
    const customerId = /^\/customers\/(\d+)$/.exec(path)?.[1];
    if (customerId) {
      const customer = await customerOnPhone(Number(customerId));
      return customer && { customer };
    }
    return readCopy(full);
  }

  async function post(path, body) {
    const kind = scope && CREATES.find(([, pattern]) => pattern.test(path))?.[0];
    path = await realPath(path);
    body = await realBody(body);
    if (!kind) return change('POST', path, body);

    const key = newKey();
    let tried = false;
    if (online && !waitsFor(path, body)) {
      try {
        return await request('POST', path, body, { headers: headersFor(key), limit: uploadLimit });
      } catch (error) {
        if (error.status !== 0) throw error;
        tried = true; // it may have arrived, so the same key goes with it next time
      }
    }
    const entry = await exclusive(() => addEntry(kind, path, body, key, tried));
    if (online) sync();
    return toRecord(entry);
  }

  async function change(method, path, body) {
    if (scope) {
      path = await realPath(path);
      body = await realBody(body);
      const id = idIn(path);
      if (id) {
        const edited = await editWaiting(method, path, id, body);
        if (edited) return edited;
        path = await realPath(path); // it uploaded while being edited
        if (idIn(path)) throw new ApiError(0, { message: NOT_UPLOADED });
      } else if (waitsFor(path, body)) {
        throw new ApiError(0, { message: NOT_UPLOADED });
      }
    }
    try {
      return await request(method, path, body);
    } catch (error) {
      if (error.status === 0 && scope) throw new ApiError(0, { message: NEEDS_INTERNET });
      throw error;
    }
  }

  async function editWaiting(method, path, id, body) {
    if (method === 'PUT' && /^\/(jobs|bills)\/-\d+$/.test(path)) {
      const entry = await editEntry(id, () => body);
      return entry && toRecord(entry);
    }
    if (method === 'PATCH' && /^\/customers\/-\d+$/.test(path)) {
      const entry = await editEntry(id, (old) => ({ ...checkCustomer({ ...old.body, ...body }), vehicles: old.body.vehicles }));
      return entry && toRecord(entry);
    }
    if (method === 'PATCH' && /^\/vehicles\/-\d+$/.test(path)) {
      const vehicle = checkVehicle(body);
      const entry = await editEntry(id, async (old) => {
        await assertRegNoFree(vehicle.reg_no, id);
        return old.kind === 'vehicle' ? vehicle
          : { ...old.body, vehicles: old.body.vehicles.map((v) => (v.id === id ? { ...vehicle, id } : v)) };
      });
      return entry && { vehicle: { ...vehicle, id } };
    }
    return null;
  }

  const watch = (set) => (run) => { set.add(run); return () => set.delete(run); };
  return {
    get, post,
    put: (path, body) => change('PUT', path, body),
    patch: (path, body) => change('PATCH', path, body),
    delete: (path) => change('DELETE', path),
    loadSession, signedIn, signOut, check, sync, listEntries, removeEntry, retryEntry, realId,
    getStatus: () => status,
    isSavedCopy: (data) => Boolean(data) && typeof data === 'object' && fromPhone.has(data),
    onStatus: watch(watchers),
    onReconnect: watch(reconnects),
    onUploaded: watch(uploads),
    setSignedOutHandler: (handler) => { onSignedOut = handler; },
  };
}

function oneAtATime() {
  let last = Promise.resolve();
  return (work) => {
    const result = last.then(work);
    last = result.catch(() => {});
    return result;
  };
}
