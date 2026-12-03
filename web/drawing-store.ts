/**
 * KEEP (web/drawing.ts): the web version keeps the drawing in progress in the browser's IndexedDB, under this page's
 * address only, so that a reload or the next visit finds it again; nothing is sent anywhere. (The plugin keeps
 * nothing in the browser: its drawings are files in the vault.) The drawing and its view are two records, so that
 * scrolling doesn't write the drawing again. Without IndexedDB (some private windows), nothing is kept.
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

/** Runs one request in the store and resolves with its result. */
async function inStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const request = run(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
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

export async function keepText(text: string): Promise<void> {
  await inStore('readwrite', (store) => store.put(text, TEXT)).catch(() => undefined);
}

export async function keepView(view: ViewState): Promise<void> {
  await inStore('readwrite', (store) => store.put(view, VIEW)).catch(() => undefined);
}
