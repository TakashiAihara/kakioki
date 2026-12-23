import type { PendingCapture } from "./types.ts";

const DB_NAME = "kakioki";
const STORE = "kv";
const KEY = "pending-capture";

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const transact = async <T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> => {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
};

export const putPending = async (value: PendingCapture): Promise<void> => {
  await transact("readwrite", (store) => store.put(value, KEY));
};

export const takePending = async (): Promise<PendingCapture | null> => {
  const value = await transact<unknown>("readonly", (store) => store.get(KEY));
  if (value === undefined) return null;
  await transact("readwrite", (store) => store.delete(KEY));
  return value as PendingCapture;
};
