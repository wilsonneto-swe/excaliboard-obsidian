/**
 * KEEP (web/drawing.ts): the web version keeps the drawing in progress in the browser's IndexedDB, under this page's
 * address only, so that a reload or the next visit finds it again; nothing is sent anywhere. (The plugin keeps
 * nothing in the browser: its drawings are files in the vault.) The drawing and its view are two records, so that
 * scrolling doesn't write the drawing again. A write counts once its transaction completes; without IndexedDB (some
 * private windows), or with the browser's storage full, nothing is kept and the writes say so.
 */
import type { ViewState } from '../src/editor';
import type { KeptDrawing } from './drawing';

const DATABASE = 'excaliboard';
const STORE = 'drawing';
const TEXT = 'text';
const VIEW = 'view';

let database: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  return (database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB did not open'));
  }));
}

/** Runs one request in the store and resolves with its result once its transaction is complete. */
async function inStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const request = run(transaction.objectStore(STORE));
    const fail = (): void => reject(transaction.error ?? request.error ?? new Error('IndexedDB request failed'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = fail;
    transaction.onabort = fail;
  });
}

/** The drawing kept from the last visit, or null. */
export async function readKept(): Promise<KeptDrawing | null> {
  try {
    const text: unknown = await inStore('readonly', (store) => store.get(TEXT));
    const view: unknown = await inStore('readonly', (store) => store.get(VIEW));
    return typeof text === 'string' ? { text, view: (view as ViewState | undefined) ?? null } : null;
  } catch {
    return null;
  }
}

/** Keeps a value; resolves with whether the browser stored it. */
const put = (value: unknown, key: string): Promise<boolean> =>
  inStore('readwrite', (store) => store.put(value, key)).then(
    () => true,
    () => false,
  );

export const browserStore = {
  text: (text: string): Promise<boolean> => put(text, TEXT),
  view: (view: ViewState): Promise<boolean> => put(view, VIEW),
};
