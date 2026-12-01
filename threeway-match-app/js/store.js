// Local persistence in IndexedDB (stays on this PC / this browser profile).
// Stores: files (extracted lines per uploaded file), state (status/note/first-seen per exception key),
// runs (run log), settings. Falls back to memory if IndexedDB is unavailable.
window.TWM = window.TWM || {};

TWM.store = (function () {
  const DB_NAME = 'threeway-match';
  const KEY_OF = { files: 'name', state: 'key', runs: 'id', settings: 'id' };
  let dbp = null;
  const mem = { files: new Map(), state: new Map(), runs: new Map(), settings: new Map() };
  let useMem = false;
  let runSeq = 0;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          db.createObjectStore('files', { keyPath: 'name' });
          db.createObjectStore('state', { keyPath: 'key' });
          db.createObjectStore('runs', { keyPath: 'id', autoIncrement: true });
          db.createObjectStore('settings', { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => { useMem = true; resolve(null); };
        req.onblocked = () => { useMem = true; resolve(null); };
      } catch (e) {
        useMem = true; resolve(null);
      }
    });
    return dbp;
  }

  function reqP(r) {
    return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  }

  async function tx(store, mode, fn) {
    const db = await open();
    if (!db || useMem) return fn(null);
    const t = db.transaction(store, mode);
    const result = await fn(t.objectStore(store));
    await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
    return result;
  }

  async function getAll(store) {
    return tx(store, 'readonly', (s) => (s ? reqP(s.getAll()) : Array.from(mem[store].values())));
  }
  async function get(store, k) {
    return tx(store, 'readonly', (s) => (s ? reqP(s.get(k)) : mem[store].get(k)));
  }
  async function putMany(store, items) {
    return tx(store, 'readwrite', (s) => {
      for (const it of items) {
        if (s) s.put(it);
        else {
          if (store === 'runs' && it.id == null) it.id = ++runSeq;
          mem[store].set(it[KEY_OF[store]], it);
        }
      }
    });
  }
  async function del(store, k) {
    return tx(store, 'readwrite', (s) => (s ? s.delete(k) : mem[store].delete(k)));
  }
  async function clear(store) {
    return tx(store, 'readwrite', (s) => (s ? s.clear() : mem[store].clear()));
  }

  return {
    open,
    isPersistent: async () => { await open(); return !useMem; },
    getFiles: () => getAll('files'),
    putFiles: (files) => putMany('files', files),
    deleteFile: (name) => del('files', name),
    clearFiles: () => clear('files'),
    getState: () => getAll('state'),
    putState: (items) => putMany('state', items),
    clearState: () => clear('state'),
    getRuns: () => getAll('runs'),
    addRun: (run) => putMany('runs', [run]),
    clearRuns: () => clear('runs'),
    getSettings: async () => (await get('settings', 'main')) || null,
    putSettings: (s) => putMany('settings', [Object.assign({}, s, { id: 'main' })]),
  };
})();
