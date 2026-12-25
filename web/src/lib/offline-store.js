// Garage data kept on this phone, in the browser's own database.
// Tables: "copies" (what screens last loaded), "entries" (waiting to upload), "ids" (the number the
// server gave each uploaded entry) and "session" (who was signed in).

const NAME = 'garage-saathi';
export const TABLES = ['copies', 'entries', 'ids', 'session'];

let opening;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => TABLES.forEach((table) => request.result.createObjectStore(table));
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => { opening = undefined; };
      db.onversionchange = () => { db.close(); opening = undefined; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
  opening.catch(() => { opening = undefined; });
  return opening;
}

/** Resolves only once the browser has really kept the changes. */
async function run(tables, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(tables, mode);
    const result = work(tx);
    tx.oncomplete = () => resolve(result?.());
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

const startingWith = (prefix) => IDBKeyRange.bound(prefix, `${prefix}\uffff`);

export const browserStore = {
  read: (table, key) => run([table], 'readonly', (tx) => {
    const request = tx.objectStore(table).get(key);
    return () => request.result;
  }),
  /** Values whose key starts with `prefix`, in key order. */
  list: (table, prefix) => run([table], 'readonly', (tx) => {
    const request = tx.objectStore(table).getAll(startingWith(prefix));
    return () => request.result;
  }),
  /** Every change is kept, or none. Each is [table, key, value], where no value deletes the key. */
  write: (changes) => run(TABLES, 'readwrite', (tx) => {
    for (const [table, key, value] of changes) {
      if (value === undefined) tx.objectStore(table).delete(key);
      else tx.objectStore(table).put(value, key);
    }
  }),
  /** Deletes the keys that start with `prefix`. */
  clear: (table, prefix) => run([table], 'readwrite', (tx) => { tx.objectStore(table).delete(startingWith(prefix)); }),
};
