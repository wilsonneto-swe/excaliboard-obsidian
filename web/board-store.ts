/**
 * BOARDS (the web version only): where the boards are kept, in the browser's IndexedDB under this page's address, and
 * nowhere else: nothing is sent anywhere, and there is no account. (The plugin keeps nothing in the browser: its
 * drawings are files in the vault.)
 *  - Four stores: the boards (name, times, picture), their drawings' text, their views (scroll and zoom), and a few
 *    settings (the board last open, whether the panel is docked). A board's text and view are records of their own,
 *    so that listing the boards reads no drawing and scrolling writes no drawing.
 *  - A write counts once its transaction completes; without IndexedDB (some private windows), or with the browser's
 *    storage full, the writes say so. Without IndexedDB the page keeps its boards in memory (memoryStore) until it
 *    closes; with the storage full, what it refused stays in memory for the page (withMemory).
 *  - TABS: a write changes only the fields of a board's record it names, in the record as stored, so that another
 *    tab's change to the others (a new name, a later edit) stays.
 *  - MIGRATE: the 0.4 web version kept one drawing (the store "drawing", keys "text" and "view"); opening the database
 *    in its new version turns that drawing into the board "My board", the one open.
 *  - BLOCKED: a tab of an older version, still open, can hold the database at its old version, which the 0.4 version
 *    never let go of: rather than wait for that tab to close, the page opens with its boards in memory, and says why.
 *    This version lets go of the database whenever a newer one asks for it.
 */
import type { ViewState } from '../src/editor';
import { newBoardId, type BoardInfo } from './boards';

/** A board's drawing as it is kept: its text (plain Excalidraw JSON) and its view. */
export interface KeptBoard {
  text: string;
  view: ViewState | null;
}

/** What one write changes; each part is optional. */
export interface BoardChanges {
  /**
   * The board's record: in a record stored already only its `fields` change (TABS), when they are named. With fields
   * named and no record stored (another tab deleted the board), the record is written only with the drawing's text:
   * a picture or a name alone doesn't bring a deleted board back, without its drawing.
   */
  info?: BoardInfo;
  fields?: readonly (keyof BoardInfo)[];
  text?: string;
  view?: ViewState | null;
}

/** TABS: the record a write of `info` makes of the one stored: only the fields named, or all of it. */
export function mergeInfo(stored: BoardInfo | undefined, info: BoardInfo, fields?: readonly (keyof BoardInfo)[]) {
  if (!stored || !fields) return { ...info };
  return fields.reduce<BoardInfo>((record, field) => ({ ...record, [field]: info[field] }), stored);
}

export interface BoardStore {
  /** Whether the boards outlast the page: false for the boards kept in memory. */
  readonly lasting: boolean;
  boards(): Promise<BoardInfo[]>;
  board(id: string): Promise<KeptBoard | null>;
  /** Writes the changes in one go; resolves with whether the browser stored them. */
  put(id: string, changes: BoardChanges): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  setting(key: string): Promise<unknown>;
  setSetting(key: string, value: unknown): Promise<boolean>;
}

const DATABASE = 'excaliboard';
const VERSION = 2;
const BOARDS = 'boards';
const TEXTS = 'texts';
const VIEWS = 'views';
const SETTINGS = 'settings';
/** MIGRATE: the 0.4 web version's store, and the name its drawing gets as a board. */
const OLD_STORE = 'drawing';
export const MIGRATED_NAME = 'My board';

/**
 * The boards in IndexedDB; null when this browser has no IndexedDB for this page, 'blocked' when a tab of an older
 * version holds the database (BLOCKED).
 */
export function openBrowserStore(): Promise<BoardStore | 'blocked' | null> {
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DATABASE, VERSION);
    } catch {
      resolve(null);
      return;
    }
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      resolve('blocked');
    };
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of [BOARDS, TEXTS, VIEWS, SETTINGS])
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      if (db.objectStoreNames.contains(OLD_STORE) && request.transaction) migrate(request.transaction);
    };
    request.onsuccess = () => {
      if (blocked) request.result.close(); // opened once the other tab went: this page keeps its boards in memory
      else resolve(new IndexedBoardStore(request.result));
    };
    request.onerror = () => resolve(null);
  });
}

/** MIGRATE: the old drawing becomes a board, in the transaction that creates the new stores. */
function migrate(transaction: IDBTransaction): void {
  const old = transaction.objectStore(OLD_STORE);
  const text = old.get('text');
  const view = old.get('view');
  view.onsuccess = () => {
    if (typeof text.result === 'string') {
      const now = Date.now();
      const id = newBoardId();
      const info: BoardInfo = {
        id,
        name: MIGRATED_NAME,
        created: now,
        updated: now,
        thumbnail: null,
        revision: newBoardId(),
      };
      transaction.objectStore(BOARDS).put(info, id);
      transaction.objectStore(TEXTS).put(text.result, id);
      if (view.result) transaction.objectStore(VIEWS).put(view.result, id);
      transaction.objectStore(SETTINGS).put(id, 'current');
    }
    transaction.db.deleteObjectStore(OLD_STORE);
  };
}

class IndexedBoardStore implements BoardStore {
  readonly lasting = true;

  constructor(private readonly db: IDBDatabase) {
    // A newer version of the page, open in another tab, may need to upgrade the database: let it.
    db.onversionchange = () => db.close();
  }

  /** Runs `work` in one transaction over `stores`; resolves with its result once the transaction completes. */
  private run<T>(stores: string[], mode: IDBTransactionMode, work: (transaction: IDBTransaction) => () => T) {
    return new Promise<T>((resolve, reject) => {
      let transaction: IDBTransaction;
      try {
        transaction = this.db.transaction(stores, mode);
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      const result = work(transaction);
      const fail = (): void => reject(transaction.error ?? new Error('IndexedDB transaction failed'));
      transaction.oncomplete = () => resolve(result());
      transaction.onerror = fail;
      transaction.onabort = fail;
    });
  }

  async boards(): Promise<BoardInfo[]> {
    return this.run([BOARDS], 'readonly', (transaction) => {
      const request = transaction.objectStore(BOARDS).getAll();
      return () => request.result as BoardInfo[];
    }).catch(() => []);
  }

  async board(id: string): Promise<KeptBoard | null> {
    return this.run([TEXTS, VIEWS], 'readonly', (transaction) => {
      const text = transaction.objectStore(TEXTS).get(id);
      const view = transaction.objectStore(VIEWS).get(id);
      return () =>
        typeof text.result === 'string' ? { text: text.result, view: (view.result as ViewState | undefined) ?? null } : null;
    }).catch(() => null);
  }

  put(id: string, changes: BoardChanges): Promise<boolean> {
    const stores = [
      ...(changes.info ? [BOARDS] : []),
      ...(changes.text !== undefined ? [TEXTS] : []),
      ...(changes.view !== undefined ? [VIEWS] : []),
    ];
    if (!stores.length) return Promise.resolve(true);
    return this.run(stores, 'readwrite', (transaction) => {
      const { info, fields } = changes;
      if (info) {
        const boards = transaction.objectStore(BOARDS);
        if (fields) {
          const request = boards.get(id);
          request.onsuccess = () => {
            const stored = request.result as BoardInfo | undefined;
            if (stored || changes.text !== undefined) boards.put(mergeInfo(stored, info, fields), id);
          };
        } else boards.put(info, id);
      }
      if (changes.text !== undefined) transaction.objectStore(TEXTS).put(changes.text, id);
      if (changes.view === null) transaction.objectStore(VIEWS).delete(id);
      else if (changes.view) transaction.objectStore(VIEWS).put(changes.view, id);
      return () => true;
    }).catch(() => false);
  }

  remove(id: string): Promise<boolean> {
    return this.run([BOARDS, TEXTS, VIEWS], 'readwrite', (transaction) => {
      for (const store of [BOARDS, TEXTS, VIEWS]) transaction.objectStore(store).delete(id);
      return () => true;
    }).catch(() => false);
  }

  setting(key: string): Promise<unknown> {
    return this.run([SETTINGS], 'readonly', (transaction) => {
      const request = transaction.objectStore(SETTINGS).get(key);
      return () => request.result as unknown;
    }).catch(() => undefined);
  }

  setSetting(key: string, value: unknown): Promise<boolean> {
    return this.run([SETTINGS], 'readwrite', (transaction) => {
      transaction.objectStore(SETTINGS).put(value, key);
      return () => true;
    }).catch(() => false);
  }
}

/** The boards kept in memory, for a browser that keeps nothing: they last until the page closes. */
export function memoryStore(): BoardStore & { readonly full: { value: boolean } } {
  const infos = new Map<string, BoardInfo>();
  const texts = new Map<string, string>();
  const views = new Map<string, ViewState>();
  const settings = new Map<string, unknown>();
  /** For tests: a full store refuses every write. */
  const full = { value: false };
  const write = (work: () => void): Promise<boolean> => {
    if (full.value) return Promise.resolve(false);
    work();
    return Promise.resolve(true);
  };
  return {
    lasting: false,
    full,
    boards: () => Promise.resolve([...infos.values()].map((info) => ({ ...info }))),
    board: (id) => {
      const text = texts.get(id);
      return Promise.resolve(text === undefined ? null : { text, view: views.get(id) ?? null });
    },
    put: (id, changes) =>
      write(() => {
        const stored = infos.get(id);
        if (changes.info && (stored || !changes.fields || changes.text !== undefined))
          infos.set(id, mergeInfo(stored, changes.info, changes.fields));
        if (changes.text !== undefined) texts.set(id, changes.text);
        if (changes.view === null) views.delete(id);
        else if (changes.view) views.set(id, { ...changes.view });
      }),
    remove: (id) =>
      write(() => {
        infos.delete(id);
        texts.delete(id);
        views.delete(id);
      }),
    setting: (key) => Promise.resolve(settings.get(key)),
    setSetting: (key, value) => write(() => settings.set(key, value)),
  };
}

/**
 * KEEP: two writes of one board as one, the newer's values first. Of the record, the newer write changes only the
 * fields it names (all of them when it names none), over the older write's record; together they change the fields
 * either names, or all of them when either names none.
 */
function combine(older: BoardChanges | undefined, newer: BoardChanges): BoardChanges {
  if (!older) return newer;
  let info = newer.info ?? older.info;
  let fields = newer.info ? newer.fields : older.fields;
  if (older.info && newer.info) {
    info = mergeInfo(older.info, newer.info, newer.fields);
    fields = older.fields && newer.fields && [...new Set([...older.fields, ...newer.fields])];
  }
  const text = newer.text ?? older.text;
  const view = newer.view !== undefined ? newer.view : older.view;
  return {
    ...(info ? { info } : {}),
    ...(info && fields ? { fields } : {}),
    ...(text !== undefined ? { text } : {}),
    ...(view !== undefined ? { view } : {}),
  };
}

/**
 * KEEP: what is still refused of `pending` once `written` is stored: what it didn't write. A whole record refused (a
 * board added) waits for a save of its drawing with the fields written since, as the store had no record to take
 * them.
 */
function without(pending: BoardChanges | undefined, written: BoardChanges): BoardChanges | undefined {
  if (!pending) return undefined;
  let { info, fields } = pending;
  if (info && written.info) {
    if (!written.fields) info = undefined; // the whole record written
    else if (fields) {
      fields = fields.filter((field) => !written.fields?.includes(field));
      if (!fields.length) info = undefined;
    } else info = mergeInfo(info, written.info, written.fields);
  }
  const view = written.view !== undefined ? undefined : pending.view;
  const left: BoardChanges = {
    ...(info ? { info } : {}),
    ...(info && fields ? { fields } : {}),
    ...(pending.text !== undefined ? { text: pending.text } : {}),
    ...(view !== undefined ? { view } : {}),
  };
  return left.info || left.text !== undefined || left.view !== undefined ? left : undefined;
}

/**
 * KEEP: what `store` refused (its storage full), kept in memory while the page is open and read before what the store
 * has, so that a board the browser refused still opens, copies and downloads as it was drawn, and a board whose
 * deletion it refused stays deleted for the page (only: deleting it again later could delete what another tab saved
 * there since, so it shows again in the next visit). A board's refused writes are tried again with the next save of
 * its drawing, as one write: a board whose addition was refused is stored whole, drawing and all, by it. Its other
 * writes (a view, a name, a picture) go on their own and clear only what they wrote, so that a drawing counts as
 * stored only when a save of a drawing stored it. A board's writes and reads run one after another, so that each
 * starts from what is refused when it starts, and a read pairs a drawing and a view of the same moment.
 */
export function withMemory(store: BoardStore): BoardStore {
  const refused = new Map<string, BoardChanges>();
  const deleted = new Set<string>();
  const queues = new Map<string, Promise<unknown>>();
  /** Runs `write` once the board's writes before it are done. */
  const inTurn = <T,>(id: string, write: () => Promise<T>): Promise<T> => {
    const next = (queues.get(id) ?? Promise.resolve()).then(write);
    const settled = next.catch(() => undefined);
    queues.set(id, settled);
    void settled.then(() => queues.get(id) === settled && queues.delete(id));
    return next;
  };
  return {
    lasting: store.lasting,
    async boards() {
      const stored = (await store.boards()).filter(({ id }) => !deleted.has(id));
      const ids = new Set(stored.map(({ id }) => id));
      const patched = stored.map((info) => {
        const changes = refused.get(info.id);
        return changes?.info ? mergeInfo(info, changes.info, changes.fields) : info;
      });
      const added = [...refused].flatMap(([id, { info, text }]) =>
        info && text !== undefined && !ids.has(id) && !deleted.has(id) ? [info] : [],
      );
      return [...patched, ...added];
    },
    board(id) {
      return inTurn(id, async () => {
        const stored = deleted.has(id) ? null : await store.board(id);
        const changes = refused.get(id);
        const text = changes?.text ?? stored?.text;
        if (deleted.has(id) || text === undefined) return null;
        return { text, view: changes?.view !== undefined ? changes.view : (stored?.view ?? null) };
      });
    },
    put(id, changes) {
      return inTurn(id, async () => {
        deleted.delete(id);
        const pending = refused.get(id);
        const drawing = changes.text !== undefined; // a save of the drawing carries what is refused
        const stored = await store.put(id, drawing ? combine(pending, changes) : changes);
        const left = !stored ? combine(pending, changes) : drawing ? undefined : without(pending, changes);
        if (left) refused.set(id, left);
        else refused.delete(id);
        return stored;
      });
    },
    remove(id) {
      return inTurn(id, async () => {
        refused.delete(id);
        const done = await store.remove(id);
        if (done) deleted.delete(id);
        else deleted.add(id);
        return done;
      });
    },
    setting: (key) => store.setting(key),
    setSetting: (key, value) => store.setSetting(key, value),
  };
}
