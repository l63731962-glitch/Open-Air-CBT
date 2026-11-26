// Tiny key-value store on IndexedDB with a localStorage fallback.
const DB = "aloc-cbt", STORE = "kv";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(req.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
  });
}

export async function get<T>(key: string): Promise<T | undefined> {
  try { return await run("readonly", (s) => s.get(key) as IDBRequest<T>); }
  catch {
    try { const v = localStorage.getItem("cbt:" + key); return v ? (JSON.parse(v) as T) : undefined; } catch { return undefined; }
  }
}

export async function set(key: string, value: unknown): Promise<void> {
  try { await run("readwrite", (s) => s.put(value, key)); }
  catch { try { localStorage.setItem("cbt:" + key, JSON.stringify(value)); } catch { /* storage full or blocked */ } }
}

export async function del(key: string): Promise<void> {
  try { await run("readwrite", (s) => s.delete(key)); } catch { /* ignore */ }
  try { localStorage.removeItem("cbt:" + key); } catch { /* ignore */ }
}
