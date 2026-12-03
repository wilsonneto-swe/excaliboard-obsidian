// Where the web version keeps its boards (web/board-store.ts): IndexedDB (here fake-indexeddb, in memory), the move of
// the 0.4 web version's one drawing into a board, and the boards kept in memory when the browser keeps nothing.
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { MIGRATED_NAME, memoryStore, openBrowserStore, withMemory, type BoardStore } from '../web/board-store';
import type { BoardInfo } from '../web/boards';

const info = (id: string, name = id): BoardInfo => ({ id, name, created: 1, updated: 2, thumbnail: null, revision: 'r1' });
const view = { scrollX: 10, scrollY: -20, zoom: 1.5 };

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory(); // a browser that has never seen the page
});

async function browserStore(): Promise<BoardStore> {
  const store = await openBrowserStore();
  if (!store || store === 'blocked') throw new Error('IndexedDB did not open');
  return store;
}

/** The 0.4 web version's database, as its drawing-store.ts wrote it; `keepOpen` as a tab of it still open holds it. */
function oldDatabase(records: Record<string, unknown>, keepOpen = false): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('excaliboard', 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('drawing');
      for (const [key, value] of Object.entries(records)) store.put(value, key);
    };
    request.onsuccess = () => {
      if (!keepOpen) request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error('not opened'));
  });
}

function storeNames(): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('excaliboard');
    request.onsuccess = () => {
      const names = [...request.result.objectStoreNames];
      request.result.close();
      resolve(names);
    };
    request.onerror = () => reject(request.error ?? new Error('not opened'));
  });
}

describe.each([
  ['IndexedDB', browserStore],
  ['memory', () => Promise.resolve(memoryStore())],
])('the boards kept in %s', (_where, open) => {
  it('keeps a board, its drawing and its view, and lists it without its drawing', async () => {
    const store = await open();
    expect(await store.boards()).toEqual([]);
    expect(await store.put('a', { info: info('a', 'Plan'), text: '{"a":1}', view })).toBe(true);
    expect(await store.put('b', { info: info('b'), text: '{"b":1}' })).toBe(true);
    expect((await store.boards()).map(({ name }) => name).sort()).toEqual(['Plan', 'b']);
    expect(await store.board('a')).toEqual({ text: '{"a":1}', view });
    expect(await store.board('b')).toEqual({ text: '{"b":1}', view: null });
    expect(await store.board('none')).toBeNull();
  });

  it('changes only what a write names', async () => {
    const store = await open();
    await store.put('a', { info: info('a'), text: 'one', view });
    await store.put('a', { info: info('a', 'Renamed') });
    await store.put('a', { view: { ...view, zoom: 2 } });
    expect(await store.boards()).toEqual([info('a', 'Renamed')]);
    expect(await store.board('a')).toEqual({ text: 'one', view: { ...view, zoom: 2 } });
    await store.put('a', { view: null });
    expect(await store.board('a')).toEqual({ text: 'one', view: null });
  });

  it("TABS: changes only the fields of the record a write names, as stored", async () => {
    const store = await open();
    await store.put('a', { info: info('a', 'Plan'), text: 'one' });
    await store.put('a', { info: { ...info('a', 'Renamed elsewhere'), updated: 50 }, fields: ['name'] });
    expect(await store.boards()).toEqual([{ ...info('a'), name: 'Renamed elsewhere' }]);
    await store.put('a', { info: { ...info('a', 'Stale'), updated: 60, thumbnail: 'pic' }, fields: ['updated', 'thumbnail'] });
    expect(await store.boards()).toEqual([{ ...info('a'), name: 'Renamed elsewhere', updated: 60, thumbnail: 'pic' }]);
    // None stored (deleted in another tab): a picture or a name alone doesn't bring it back; its drawing does.
    expect(await store.put('gone', { info: info('gone', 'Gone'), fields: ['thumbnail'] })).toBe(true);
    expect((await store.boards()).find(({ id }) => id === 'gone')).toBeUndefined();
    await store.put('gone', { info: info('gone', 'Gone'), fields: ['updated'], text: 'drawn again' });
    expect((await store.boards()).find(({ id }) => id === 'gone')).toEqual(info('gone', 'Gone'));
    expect(await store.board('gone')).toEqual({ text: 'drawn again', view: null });
  });

  it('deletes a board with its drawing and view, and keeps the settings', async () => {
    const store = await open();
    await store.put('a', { info: info('a'), text: 'one', view });
    await store.put('b', { info: info('b'), text: 'two' });
    expect(await store.setSetting('current', 'a')).toBe(true);
    expect(await store.remove('a')).toBe(true);
    expect(await store.boards()).toEqual([info('b')]);
    expect(await store.board('a')).toBeNull();
    expect(await store.setting('current')).toBe('a');
    expect(await store.setting('unknown')).toBeUndefined();
  });
});

describe('IndexedDB', () => {
  it('keeps the boards from one visit to the next', async () => {
    const first = await browserStore();
    await first.put('a', { info: info('a', 'Plan'), text: 'one', view });
    await first.setSetting('docked', true);
    const next = await browserStore();
    expect(next.lasting).toBe(true);
    expect(await next.boards()).toEqual([info('a', 'Plan')]);
    expect(await next.board('a')).toEqual({ text: 'one', view });
    expect(await next.setting('docked')).toBe(true);
  });

  it('MIGRATE: turns the 0.4 drawing and its view into the board open, and drops the old store', async () => {
    await oldDatabase({ text: '{"type":"excalidraw","elements":[]}', view });
    const store = await browserStore();
    const boards = await store.boards();
    expect(boards).toHaveLength(1);
    const [migrated] = boards as [BoardInfo];
    expect(migrated.name).toBe(MIGRATED_NAME);
    expect(migrated.thumbnail).toBeNull();
    expect(await store.board(migrated.id)).toEqual({ text: '{"type":"excalidraw","elements":[]}', view });
    expect(await store.setting('current')).toBe(migrated.id);
    expect((await storeNames()).sort()).toEqual(['boards', 'settings', 'texts', 'views']);
  });

  it('MIGRATE: makes no board when the 0.4 version kept no drawing', async () => {
    await oldDatabase({});
    const store = await browserStore();
    expect(await store.boards()).toEqual([]);
    expect(await store.setting('current')).toBeUndefined();
    expect(await storeNames()).not.toContain('drawing');
  });

  it('MIGRATE: keeps a drawing kept without a view', async () => {
    await oldDatabase({ text: 'drawing' });
    const store = await browserStore();
    const [migrated] = (await store.boards()) as [BoardInfo];
    expect(await store.board(migrated.id)).toEqual({ text: 'drawing', view: null });
  });

  it("BLOCKED: says so when a tab of the 0.4 version holds the database, and migrates once it is let go", async () => {
    const old = await oldDatabase({ text: 'drawing' }, true); // never closes: the 0.4 version doesn't
    expect(await openBrowserStore()).toBe('blocked');
    old.close(); // that tab closes
    await new Promise((resolve) => setTimeout(resolve, 50));
    const store = await browserStore();
    expect((await store.boards()).map(({ name }) => name)).toEqual([MIGRATED_NAME]);
  });

  it('lets go of the database when a newer version asks for it', async () => {
    await browserStore();
    const newer = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('excaliboard', 3);
      request.onsuccess = () => resolve(request.result);
      request.onblocked = () => reject(new Error('blocked'));
    });
    expect(newer.version).toBe(3);
    newer.close();
  });

  it('is null in a browser without IndexedDB', async () => {
    Reflect.deleteProperty(globalThis, 'indexedDB');
    expect(await openBrowserStore()).toBeNull();
  });
});

describe('KEEP: what the browser refused, for the page', () => {
  it('stores a board whose addition was refused whole, drawing and all, with the next save of its drawing', async () => {
    const full = memoryStore();
    const store = withMemory(full);
    full.full.value = true;
    expect(await store.put('a', { info: info('a', 'Imported'), text: 'drawing' })).toBe(false);
    full.full.value = false;
    // A picture or a name alone stores no record without its drawing; the board stays in memory, whole, with them.
    expect(await store.put('a', { info: { ...info('a', 'Imported'), thumbnail: 'pic' }, fields: ['thumbnail'] })).toBe(true);
    expect(await store.put('a', { info: { ...info('a', 'Renamed'), thumbnail: 'pic' }, fields: ['name'] })).toBe(true);
    expect(await full.boards()).toEqual([]);
    expect(await store.board('a')).toEqual({ text: 'drawing', view: null });
    expect(await store.boards()).toEqual([{ ...info('a', 'Renamed'), thumbnail: 'pic' }]);
    // The next save of its drawing stores it whole (its record as the page has it: the save's snapshot may be older).
    const save = { ...info('a', 'Imported'), updated: 7 };
    expect(await store.put('a', { info: save, fields: ['updated'], text: 'drawn' })).toBe(true);
    expect(await full.boards()).toEqual([{ ...info('a', 'Renamed'), thumbnail: 'pic', updated: 7 }]);
    expect(await full.board('a')).toEqual({ text: 'drawn', view: null });
  });

  it('stores a refused name with the next write the store takes, and shows other tabs’ changes meanwhile', async () => {
    const full = memoryStore();
    await full.put('a', { info: info('a', 'Plan'), text: 'one' });
    const store = withMemory(full);
    full.full.value = true;
    await store.put('a', { info: info('a', 'Renamed here'), fields: ['name'] });
    full.full.value = false;
    await full.put('a', { info: { ...info('a'), thumbnail: 'other tab' }, fields: ['thumbnail'] });
    expect(await store.boards()).toEqual([{ ...info('a', 'Renamed here'), thumbnail: 'other tab' }]);
    await store.put('a', { info: { ...info('a', 'Renamed here'), updated: 9 }, fields: ['updated'], text: 'two' });
    expect(await full.boards()).toEqual([{ ...info('a', 'Renamed here'), updated: 9, thumbnail: 'other tab' }]);
  });

  it("keeps a refused save waiting through a later rename, whose stale edit time it doesn't take", async () => {
    const full = memoryStore();
    await full.put('a', { info: info('a', 'Plan'), text: 'one' }); // edited at 2
    const store = withMemory(full);
    full.full.value = true;
    await store.put('a', { info: { ...info('a', 'Plan'), updated: 50 }, fields: ['updated'], text: 'two' });
    full.full.value = false;
    // The page's record still has the edit time stored last (2): the rename names only the name, and goes alone.
    expect(await store.put('a', { info: info('a', 'Renamed'), fields: ['name'] })).toBe(true);
    expect(await full.boards()).toEqual([info('a', 'Renamed')]);
    expect(await store.boards()).toEqual([{ ...info('a', 'Renamed'), updated: 50 }]); // the save, still waiting
    expect(await store.board('a')).toEqual({ text: 'two', view: null });
    // The next save of the drawing stores it, with what waited.
    await store.put('a', { info: { ...info('a', 'Renamed'), updated: 60 }, fields: ['updated'], text: 'three' });
    expect(await full.boards()).toEqual([{ ...info('a', 'Renamed'), updated: 60 }]);
    expect(await full.board('a')).toEqual({ text: 'three', view: null });
  });

  it("doesn't store a refused drawing with a later view: only a save of a drawing stores one", async () => {
    const full = memoryStore();
    await full.put('a', { info: info('a'), text: 'A' });
    const store = withMemory(full);
    full.full.value = true;
    await store.put('a', { text: 'B' });
    full.full.value = false;
    expect(await store.put('a', { view })).toBe(true);
    expect(await full.board('a')).toEqual({ text: 'A', view }); // B still waits, as the page counts it unsaved
    expect(await store.board('a')).toEqual({ text: 'B', view });
  });

  it('reads a drawing and a view of the same moment, after the writes before it', async () => {
    const full = memoryStore();
    await full.put('a', { info: info('a'), text: 'A' });
    const store = withMemory(full);
    full.full.value = true;
    await store.put('a', { text: 'B' }); // refused
    full.full.value = false;
    const saving = store.put('a', { text: 'C', view });
    const read = store.board('a'); // asked while C is being written
    await saving;
    expect(await read).toEqual({ text: 'C', view });
  });

  it('writes a board one write at a time, so that a view written with a drawing replays no older one', async () => {
    const full = memoryStore();
    await full.put('a', { info: info('a'), text: 'A' });
    const store = withMemory(full);
    full.full.value = true;
    await store.put('a', { text: 'B' }); // refused: B waits in memory
    full.full.value = false;
    expect(await Promise.all([store.put('a', { text: 'C' }), store.put('a', { view })])).toEqual([true, true]);
    expect(await full.board('a')).toEqual({ text: 'C', view });
    expect(await store.board('a')).toEqual({ text: 'C', view });
  });

  it('keeps a board deleted for the page when the store refused the deletion, and leaves the store alone after', async () => {
    const full = memoryStore();
    await full.put('a', { info: info('a'), text: 'one' });
    await full.put('b', { info: info('b'), text: 'two' });
    const store = withMemory(full);
    full.full.value = true;
    expect(await store.remove('a')).toBe(false);
    expect((await store.boards()).map(({ id }) => id)).toEqual(['b']);
    expect(await store.board('a')).toBeNull();
    full.full.value = false;
    await full.put('a', { text: 'saved again in another tab' });
    await store.put('b', { text: 'two, edited' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await full.board('a')).toEqual({ text: 'saved again in another tab', view: null }); // not deleted behind its back
    expect((await store.boards()).map(({ id }) => id)).toEqual(['b']); // still deleted, for this page
  });

  it('reads what a full store refused before what it has, until the store takes it', async () => {
    const full = memoryStore();
    await full.put('a', { info: info('a', 'Plan'), text: 'one', view });
    const store = withMemory(full);
    full.full.value = true;
    expect(await store.put('a', { text: 'two', view: { ...view, zoom: 3 } })).toBe(false);
    expect(await store.put('b', { info: info('b', 'Added'), text: 'new' })).toBe(false);
    expect(await store.put('a', { info: info('a', 'Renamed'), fields: ['name'] })).toBe(false);
    expect(await store.board('a')).toEqual({ text: 'two', view: { ...view, zoom: 3 } });
    expect(await store.board('b')).toEqual({ text: 'new', view: null });
    expect((await store.boards()).map(({ name }) => name)).toEqual(['Renamed', 'Added']);
    expect(await full.board('a')).toEqual({ text: 'one', view }); // the store has what it took

    full.full.value = false;
    expect(await store.put('a', { text: 'three' })).toBe(true);
    expect(await store.board('a')).toEqual({ text: 'three', view: { ...view, zoom: 3 } }); // its view still to store
    expect(await store.remove('b')).toBe(true);
    expect(await store.board('b')).toBeNull();
    expect((await store.boards()).map(({ name }) => name)).toEqual(['Renamed']);
  });
});

describe('memory', () => {
  it("says the boards don't last, and refuses writes when full", async () => {
    const store = memoryStore();
    expect(store.lasting).toBe(false);
    store.full.value = true;
    expect(await store.put('a', { info: info('a'), text: 'one' })).toBe(false);
    expect(await store.boards()).toEqual([]);
  });
});
