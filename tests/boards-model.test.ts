// The web version's boards (web/boards-model.ts), kept in memory (web/board-store.ts): the board a visit starts with,
// saving the open board as it changes, its picture, and adding, copying, renaming, deleting, importing, downloading
// and reading again the boards, as the page's panel asks.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serializeAsJSON, type Scene } from '../src/editor';
import type { ToolbarMode } from '../src/modes';
import { EMPTY_SCENE, parseScene, type SceneData } from '../src/scene';
import { memoryStore } from '../web/board-store';
import { NEW_BOARD_NAME, type BoardInfo } from '../web/boards';
import {
  BoardsModel,
  PICTURE_MS,
  SAVE_MS,
  STORAGE_WARNING,
  WELCOME_NAME,
  type BoardsHelpers,
  type OpenBoard,
} from '../web/boards-model';

const parse = (text: string): SceneData => {
  const parsed = parseScene(text);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.scene;
};
const WELCOME = parse(readFileSync('web/welcome.excalidraw', 'utf8'));
const SAMPLE_TEXT = readFileSync('tests/fixtures/sample.excalidraw', 'utf8');
const SAMPLE = parse(SAMPLE_TEXT);
const UNREADABLE = JSON.stringify({ ...SAMPLE, elements: [{ id: 'note', type: 'stickynote', x: 0, y: 0 }] });

/** A drawing as the editor reports it; `edit` changes its first element that many times. */
const asScene = (data: SceneData, edit = 0): Scene =>
  ({
    elements: data.elements.map((el, i) =>
      i === 0 && edit ? { ...el, version: (el.version ?? 1) + edit, versionNonce: (el.versionNonce ?? 0) + edit } : el,
    ),
    appState: { viewBackgroundColor: '#ffffff', ...data.appState },
    files: data.files ?? {},
  }) as unknown as Scene;
const VIEW = { scrollX: 0, scrollY: 0, zoom: 1 };
const MOVED = { scrollX: 120, scrollY: -40, zoom: 2 };

function setup(store = memoryStore()) {
  let clock = 1_000_000;
  const warn = vi.fn<(message: string) => void>();
  const picture = vi.fn<BoardsHelpers['picture']>(() => Promise.resolve('data:image/png;base64,PICTURE'));
  const helpers: BoardsHelpers = {
    serialize: (scene) => serializeAsJSON(scene.elements, scene.appState, scene.files, 'local'),
    picture,
    warn,
    now: () => clock,
  };
  const model = new BoardsModel(store, WELCOME, helpers);
  const put = vi.spyOn(store, 'put');
  const texts = () => put.mock.calls.filter(([, changes]) => changes.text !== undefined);
  return {
    store,
    model,
    warn,
    picture,
    put,
    texts,
    tick: (ms: number) => (clock += ms),
    state: () => model.snapshot(),
    names: () => model.snapshot().boards.map(({ name }) => name),
    /** Shows a board as the page does: the editor's first report is the drawing as it was opened. */
    show: (board: OpenBoard) => model.changed(board.info.id, asScene(board.scene), board.view ?? VIEW),
  };
}

/** Holds back the store's writes until `release`, as a busy browser would: each resolves at its turn. */
function slowWrites(store: ReturnType<typeof memoryStore>) {
  const held: (() => void)[] = [];
  const put = store.put.bind(store);
  store.put = (id, changes) => new Promise((resolve) => held.push(() => resolve(put(id, changes))));
  return {
    held,
    release: async () => {
      for (let round = 0; round < 20; round++) {
        for (const write of held.splice(0)) write();
        await vi.advanceTimersByTimeAsync(0);
      }
    },
  };
}

/** A store with boards in it already, the first one most recently edited. */
async function storeWith(...boards: [name: string, text: string][]) {
  const store = memoryStore();
  let updated = 100;
  for (const [name, text] of boards.reverse()) {
    const info: BoardInfo = {
      id: `id-${name}`,
      name,
      created: 1,
      updated: updated++,
      thumbnail: null,
      revision: `r-${name}`,
    };
    await store.put(info.id, { info, text });
  }
  return store;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('FIRST: the board a visit starts with', () => {
  it('is the welcome drawing on a first visit, as the board "Welcome", fitted into the window', async () => {
    const { model, store, names } = setup();
    const board = await model.start();
    expect(board.info.name).toBe(WELCOME_NAME);
    expect(board.scene).toBe(WELCOME);
    expect(board.view).toBeNull();
    expect(names()).toEqual([WELCOME_NAME]);
    expect(parse((await store.board(board.info.id))?.text ?? '').elements).toHaveLength(WELCOME.elements.length);
    expect(await store.setting('current')).toBe(board.info.id);
  });

  it('is the board last open on a later visit, at its view', async () => {
    const store = await storeWith(['Recent', SAMPLE_TEXT], ['Older', EMPTY_SCENE]);
    await store.put('id-Older', { view: MOVED });
    await store.setSetting('current', 'id-Older');
    const { model, names } = setup(store);
    const board = await model.start();
    expect(board.info.name).toBe('Older');
    expect(board.view).toEqual(MOVED);
    expect(names()).toEqual(['Recent', 'Older']);
  });

  it('UNREADABLE: is the most recent board that opens, and a new empty one when none does', async () => {
    const store = await storeWith(['Broken', UNREADABLE], ['Fine', SAMPLE_TEXT]);
    await store.setSetting('current', 'id-Broken');
    expect((await setup(store).model.start()).info.name).toBe('Fine');

    const broken = await storeWith(['Broken', UNREADABLE]);
    const { model, names } = setup(broken);
    const board = await model.start();
    expect(board.info.name).toBe(NEW_BOARD_NAME);
    expect(board.scene.elements).toEqual([]);
    expect(names()).toEqual([NEW_BOARD_NAME, 'Broken']);
    expect((await broken.board('id-Broken'))?.text).toBe(UNREADABLE); // as it was
  });

  it("MODES: starts in the toolbar mode last picked (System design without one, or with one it doesn't know), and keeps a new one", async () => {
    const store = memoryStore();
    await store.setSetting('toolbarMode', 'system-design');
    const { model, state } = setup(store);
    await model.start();
    expect(state().toolbarMode).toBe('system-design');
    const setSetting = vi.spyOn(store, 'setSetting');
    model.setToolbarMode('system-design'); // the mode in use: nothing to do
    expect(setSetting).not.toHaveBeenCalled();
    // A mode to come (System design is the only one so far), as the toolbar would pass it.
    const next = 'next-mode' as ToolbarMode;
    model.setToolbarMode(next);
    expect(state().toolbarMode).toBe(next);
    expect(await store.setting('toolbarMode')).toBe(next);
    // None, a draft's, and one this version doesn't know.
    for (const saved of [undefined, 'system-design-simple', 'next-mode']) {
      const other = memoryStore();
      if (saved) await other.setSetting('toolbarMode', saved);
      const fresh = setup(other);
      await fresh.model.start();
      expect(fresh.state().toolbarMode, String(saved)).toBe('system-design');
    }
  });

  it('opens the panel docked as it was left', async () => {
    const store = memoryStore();
    await store.setSetting('docked', true);
    const { model, state } = setup(store);
    await model.start();
    expect(state().docked).toBe(true);
    model.setDocked(false);
    expect(await store.setting('docked')).toBe(false);
  });
});

describe('SAVE: the open board as it changes', () => {
  it("doesn't save a board just opened, then saves each change a moment later", async () => {
    const { model, show, texts, state, store, tick } = setup();
    const board = await model.start();
    const before = texts().length;
    show(board);
    model.changed(board.info.id, asScene(board.scene), MOVED); // scrolled only
    await vi.advanceTimersByTimeAsync(SAVE_MS);
    expect(texts()).toHaveLength(before);
    expect(state().boards[0]?.updated).toBe(board.info.updated); // scrolling isn't editing
    expect((await store.board(board.info.id))?.view).toEqual(MOVED);

    tick(60_000);
    model.changed(board.info.id, asScene(board.scene, 1), MOVED);
    expect(state().status).toBe('saving');
    await vi.advanceTimersByTimeAsync(SAVE_MS);
    expect(state().status).toBe('saved');
    expect(texts()).toHaveLength(before + 1);
    expect(state().boards[0]?.updated).toBe(board.info.updated + 60_000);
    const saved = parse((await store.board(board.info.id))?.text ?? '');
    expect(saved.elements[0]?.version).toBe((WELCOME.elements[0]?.version ?? 1) + 1);
  });

  it('keeps the most recently edited board first in the list', async () => {
    const { model, show, names, tick } = setup(await storeWith(['Recent', SAMPLE_TEXT], ['Older', SAMPLE_TEXT]));
    await model.start();
    const older = await model.openBoard('id-Older');
    if (!older) throw new Error('not opened');
    show(older);
    tick(1000);
    model.changed('id-Older', asScene(older.scene, 1), VIEW);
    await vi.advanceTimersByTimeAsync(SAVE_MS);
    expect(names()).toEqual(['Older', 'Recent']);
  });

  it('saves the open board before another opens, and drops late reports from a board no longer open', async () => {
    const store = await storeWith(['A', SAMPLE_TEXT], ['B', SAMPLE_TEXT]);
    const { model, show } = setup(store);
    const a = await model.start();
    show(a);
    model.changed('id-A', asScene(a.scene, 1), VIEW); // not saved yet...
    const b = await model.openBoard('id-B'); // ...but before B opens
    expect(parse((await store.board('id-A'))?.text ?? '').elements[0]?.version).toBe((SAMPLE.elements[0]?.version ?? 1) + 1);
    if (!b) throw new Error('not opened');
    show(b);
    model.changed('id-A', asScene(a.scene, 5), VIEW); // the editor of A, unmounting
    await vi.advanceTimersByTimeAsync(SAVE_MS);
    expect(parse((await store.board('id-A'))?.text ?? '').elements[0]?.version).toBe((SAMPLE.elements[0]?.version ?? 1) + 1);
    expect((await store.board('id-B'))?.text).toBe(SAMPLE_TEXT);
  });

  it('keeps a change the browser refused for the page: the board opens and downloads as it was drawn', async () => {
    const store = await storeWith(['A', SAMPLE_TEXT], ['B', SAMPLE_TEXT]);
    const { model, show } = setup(store);
    const a = await model.start();
    show(a);
    store.full.value = true;
    model.changed('id-A', asScene(a.scene, 4), VIEW);
    await model.openBoard('id-B'); // A's change wasn't stored...
    const again = await model.openBoard('id-A'); // ...but it is still there
    const edited = (SAMPLE.elements[0]?.version ?? 1) + 4;
    expect(again?.scene.elements[0]?.version).toBe(edited);
    expect(parse((await model.download('id-A'))?.text ?? '').elements[0]?.version).toBe(edited);
    expect(parse((await store.board('id-A'))?.text ?? '').elements[0]?.version).toBe(SAMPLE.elements[0]?.version);
  });

  it('keeps a board the browser refused to add, for the page', async () => {
    const store = await storeWith(['A', SAMPLE_TEXT]);
    const { model, names } = setup(store);
    await model.start();
    store.full.value = true;
    const { opened } = await model.importDrawings([{ name: 'Big.excalidraw', text: SAMPLE_TEXT }]);
    await model.openBoard('id-A');
    expect(names()).toContain('Big');
    expect((await model.openBoard(opened?.info.id ?? ''))?.info.name).toBe('Big');
    expect((await model.download(opened?.info.id ?? ''))?.name).toBe('Big');
  });

  it('saves, before another board opens, the changes reported while the open one saves', async () => {
    const store = await storeWith(['A', SAMPLE_TEXT], ['B', SAMPLE_TEXT]);
    const { model, show } = setup(store);
    const slow = slowWrites(store);
    const a = await model.start();
    show(a);
    model.changed('id-A', asScene(a.scene, 1), VIEW);
    const opening = model.openBoard('id-B');
    await vi.advanceTimersByTimeAsync(0); // A's first save is under way...
    expect(slow.held.length).toBeGreaterThan(0);
    model.changed('id-A', asScene(a.scene, 2), VIEW); // ...when a newer change comes
    await slow.release();
    expect((await opening)?.info.name).toBe('B');
    expect(parse((await store.board('id-A'))?.text ?? '').elements[0]?.version).toBe((SAMPLE.elements[0]?.version ?? 1) + 2);
  });

  it('UNSTORED: says "Not saved" for a refused drawing opened again from memory, and writes it again', async () => {
    const store = await storeWith(['A', SAMPLE_TEXT], ['B', SAMPLE_TEXT]);
    const { model, show, state } = setup(store);
    const a = await model.start();
    show(a);
    store.full.value = true;
    model.changed('id-A', asScene(a.scene, 4), VIEW);
    show((await model.openBoard('id-B')) ?? a);
    const again = await model.openBoard('id-A'); // from memory
    if (!again) throw new Error('not opened');
    show(again);
    expect(state().status).toBe('saving');
    await vi.advanceTimersByTimeAsync(SAVE_MS);
    expect(state().status).toBe('failed'); // still refused: not "Saved"
    store.full.value = false;
    await model.flush(); // the page is hidden: it is written again, without a new change
    expect(state().status).toBe('saved');
    expect(parse((await store.board('id-A'))?.text ?? '').elements[0]?.version).toBe((SAMPLE.elements[0]?.version ?? 1) + 4);
  });

  it('saves every change reported while it saves before another board opens, however many', async () => {
    const store = await storeWith(['A', SAMPLE_TEXT], ['B', SAMPLE_TEXT]);
    const { model, show } = setup(store);
    const slow = slowWrites(store);
    const a = await model.start();
    show(a);
    model.changed('id-A', asScene(a.scene, 1), VIEW);
    const opening = model.openBoard('id-B');
    for (let edit = 2; edit <= 15; edit++) {
      await vi.advanceTimersByTimeAsync(0);
      model.changed('id-A', asScene(a.scene, edit), VIEW); // a change during each save
      for (const write of slow.held.splice(0)) write();
    }
    await slow.release();
    expect((await opening)?.info.name).toBe('B');
    expect(parse((await store.board('id-A'))?.text ?? '').elements[0]?.version).toBe((SAMPLE.elements[0]?.version ?? 1) + 15);
  });

  it('says when the browser refuses to keep a change, and warns once', async () => {
    const { model, show, store, state, warn } = setup();
    const board = await model.start();
    show(board);
    store.full.value = true;
    model.changed(board.info.id, asScene(board.scene, 1), VIEW);
    await vi.advanceTimersByTimeAsync(SAVE_MS);
    model.changed(board.info.id, asScene(board.scene, 2), VIEW);
    await vi.advanceTimersByTimeAsync(SAVE_MS);
    expect(state().status).toBe('failed');
    expect(warn.mock.calls).toEqual([[STORAGE_WARNING]]);
    store.full.value = false;
    model.changed(board.info.id, asScene(board.scene, 3), VIEW);
    await vi.advanceTimersByTimeAsync(SAVE_MS);
    expect(state().status).toBe('saved');
  });
});

describe('UNREADABLE: a board this Excalidraw does not open', () => {
  it("doesn't open, so nothing overwrites it, and still downloads as it is", async () => {
    const store = await storeWith(['Fine', SAMPLE_TEXT], ['Broken', UNREADABLE]);
    const { model, warn, state } = setup(store);
    await model.start();
    expect(await model.openBoard('id-Broken')).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"Broken" doesn\'t open'));
    expect(state().current).toBe('id-Fine');
    expect(await model.download('id-Broken')).toEqual({ name: 'Broken', text: UNREADABLE });
  });
});

describe('PICTURE: a picture of each board', () => {
  it('is made once changes stop for a moment, and at once when another board opens', async () => {
    const store = await storeWith(['A', SAMPLE_TEXT], ['B', SAMPLE_TEXT]);
    const { model, show, picture, state } = setup(store);
    const a = await model.start();
    show(a); // a board without a picture gets one
    await vi.advanceTimersByTimeAsync(PICTURE_MS);
    expect(picture).toHaveBeenCalledTimes(1);
    expect(state().boards.find(({ id }) => id === 'id-A')?.thumbnail).toBe('data:image/png;base64,PICTURE');
    expect((await store.boards()).find(({ id }) => id === 'id-A')?.thumbnail).toBe('data:image/png;base64,PICTURE');

    picture.mockResolvedValue('data:image/png;base64,EDITED');
    model.changed('id-A', asScene(a.scene, 1), VIEW);
    await vi.advanceTimersByTimeAsync(SAVE_MS); // saved: its picture is due in PICTURE_MS...
    await model.openBoard('id-B'); // ...but A is left now
    await vi.advanceTimersByTimeAsync(0);
    expect(state().boards.find(({ id }) => id === 'id-A')?.thumbnail).toBe('data:image/png;base64,EDITED');
  });

  it('is of the drawing as stored, never of a newer one the browser refused', async () => {
    const { model, show, picture, store } = setup();
    const board = await model.start();
    show(board);
    await vi.advanceTimersByTimeAsync(PICTURE_MS);
    picture.mockClear();
    model.changed(board.info.id, asScene(board.scene, 1), VIEW);
    await vi.advanceTimersByTimeAsync(SAVE_MS); // stored
    store.full.value = true;
    model.changed(board.info.id, asScene(board.scene, 2), VIEW);
    await vi.advanceTimersByTimeAsync(SAVE_MS + PICTURE_MS); // refused
    const pictured = picture.mock.calls.map(([scene]) => scene.elements[0]?.version);
    expect(pictured).toEqual([(WELCOME.elements[0]?.version ?? 1) + 1]);
  });

  it('is of the drawing a save stored, even when a newer one, refused later, came while it was stored', async () => {
    const store = await storeWith(['A', SAMPLE_TEXT]);
    const { model, show, picture } = setup(store);
    const a = await model.start();
    show(a);
    await vi.advanceTimersByTimeAsync(PICTURE_MS);
    picture.mockClear();
    const slow = slowWrites(store);
    model.changed('id-A', asScene(a.scene, 1), VIEW); // B
    await vi.advanceTimersByTimeAsync(SAVE_MS); // B's write is under way...
    expect(slow.held.length).toBeGreaterThan(0);
    model.changed('id-A', asScene(a.scene, 2), VIEW); // ...when C is reported
    for (const write of slow.held.splice(0)) write(); // B is stored
    await vi.advanceTimersByTimeAsync(0);
    store.full.value = true; // C will be refused
    await vi.advanceTimersByTimeAsync(SAVE_MS);
    await slow.release();
    await vi.advanceTimersByTimeAsync(PICTURE_MS);
    await slow.release();
    expect(picture.mock.calls.map(([scene]) => scene.elements[0]?.version)).toEqual([
      (SAMPLE.elements[0]?.version ?? 1) + 1,
    ]);
  });

  it('drops a picture that finished after a newer one was asked for', async () => {
    const { model, show, picture, state } = setup();
    const board = await model.start();
    const slow: ((url: string) => void)[] = [];
    picture.mockImplementation(() => new Promise((resolve) => slow.push(resolve)));
    show(board);
    await vi.advanceTimersByTimeAsync(PICTURE_MS); // a picture of the drawing as opened, slow
    model.changed(board.info.id, asScene(board.scene, 1), VIEW);
    await vi.advanceTimersByTimeAsync(SAVE_MS + PICTURE_MS); // a picture of the edit
    const [older, newer] = slow;
    newer?.('data:image/png;base64,NEWER');
    await vi.advanceTimersByTimeAsync(0);
    older?.('data:image/png;base64,OLDER');
    await vi.advanceTimersByTimeAsync(0);
    expect(state().boards[0]?.thumbnail).toBe('data:image/png;base64,NEWER');
  });

  it('is made again a moment after the board opens: the page may have closed before the last one was made', async () => {
    const store = await storeWith(['A', SAMPLE_TEXT]);
    const [stale] = await store.boards();
    if (!stale) throw new Error('no board');
    await store.put('id-A', { info: { ...stale, thumbnail: 'data:image/png;base64,STALE' } });
    const { model, show, picture, state } = setup(store);
    show(await model.start());
    await vi.advanceTimersByTimeAsync(PICTURE_MS);
    expect(picture).toHaveBeenCalledOnce();
    expect(state().boards[0]?.thumbnail).toBe('data:image/png;base64,PICTURE');
  });

  it('drops a picture being made when a newer one is asked for, before that one starts', async () => {
    const { model, show, picture, state } = setup();
    const board = await model.start();
    const slow: ((url: string) => void)[] = [];
    picture.mockImplementation(() => new Promise((resolve) => slow.push(resolve)));
    show(board);
    await vi.advanceTimersByTimeAsync(PICTURE_MS); // B: being made, slowly
    model.changed(board.info.id, asScene(board.scene, 1), VIEW);
    await vi.advanceTimersByTimeAsync(SAVE_MS); // C asked for: due in PICTURE_MS
    slow[0]?.('data:image/png;base64,B'); // B finishes first
    await vi.advanceTimersByTimeAsync(0);
    expect(state().boards[0]?.thumbnail).toBeNull();
    await vi.advanceTimersByTimeAsync(PICTURE_MS);
    slow[1]?.('data:image/png;base64,C');
    await vi.advanceTimersByTimeAsync(0);
    expect(state().boards[0]?.thumbnail).toBe('data:image/png;base64,C');
  });

  it('stays as it was when making a new one fails', async () => {
    const { model, show, picture, state } = setup();
    const board = await model.start();
    show(board);
    await vi.advanceTimersByTimeAsync(PICTURE_MS);
    picture.mockRejectedValue(new Error('no canvas'));
    model.changed(board.info.id, asScene(board.scene, 1), VIEW);
    await vi.advanceTimersByTimeAsync(SAVE_MS + PICTURE_MS);
    expect(state().boards[0]?.thumbnail).toBe('data:image/png;base64,PICTURE');
  });
});

describe('the panel’s actions', () => {
  it('New board: an empty board, numbered, open', async () => {
    const { model, state, store, names } = setup();
    await model.start();
    const first = await model.create();
    const second = await model.create();
    expect(names().slice(0, 2).sort()).toEqual([NEW_BOARD_NAME, `${NEW_BOARD_NAME} 2`]);
    expect(second.scene.elements).toEqual([]);
    expect(state().current).toBe(second.info.id);
    expect(state().renaming).toBeNull(); // the page asks for its name once it shows it
    expect((await store.board(first.info.id))?.text).toBe(EMPTY_SCENE);
    model.startRename(second.info.id, true);
    expect(state().renaming).toEqual({ id: second.info.id, fresh: true });
  });

  it('Duplicate: a copy beside it, not opened, of the open board as it is now, with its picture', async () => {
    const { model, show, state, store } = setup(await storeWith(['Plan', SAMPLE_TEXT]));
    const plan = await model.start();
    show(plan);
    await vi.advanceTimersByTimeAsync(PICTURE_MS);
    model.changed('id-Plan', asScene(plan.scene, 1), MOVED); // not saved yet
    const copy = await model.duplicate('id-Plan');
    expect(copy?.name).toBe('Plan copy');
    expect(copy?.thumbnail).toBe('data:image/png;base64,PICTURE');
    expect(state().current).toBe('id-Plan');
    expect(state().renaming).toEqual({ id: copy?.id, fresh: false });
    const kept = await store.board(copy?.id ?? '');
    expect(parse(kept?.text ?? '').elements[0]?.version).toBe((SAMPLE.elements[0]?.version ?? 1) + 1);
    expect(kept?.view).toEqual(MOVED);
    expect((await model.duplicate(copy?.id ?? ''))?.name).toBe('Plan copy 2');
  });

  it('Make a copy: a copy of the open board, opened where it was looked at', async () => {
    const { model, show, state } = setup(await storeWith(['Plan', SAMPLE_TEXT]));
    const plan = await model.start();
    show(plan);
    model.changed('id-Plan', asScene(plan.scene, 1), MOVED);
    const copy = await model.copyAndOpen();
    expect(copy?.info.name).toBe('Plan copy');
    expect(copy?.view).toEqual(MOVED);
    expect(copy?.scene.elements[0]?.version).toBe((SAMPLE.elements[0]?.version ?? 1) + 1);
    expect(state().current).toBe(copy?.info.id);
  });

  it('Rename: keeps a name cleaned up, and leaves an empty one as it was', async () => {
    const { model, state, store, names } = setup();
    const board = await model.start();
    model.startRename(board.info.id);
    await model.rename(board.info.id, '  Payments   v2 ');
    expect(names()).toEqual(['Payments v2']);
    expect(state().renaming).toBeNull();
    expect((await store.boards())[0]?.name).toBe('Payments v2');
    await model.rename(board.info.id, '   ');
    expect(names()).toEqual(['Payments v2']);
  });

  it('Delete: another board stays open; the open one gives way to the most recent; the last to a new board', async () => {
    const store = await storeWith(['A', SAMPLE_TEXT], ['B', SAMPLE_TEXT], ['C', SAMPLE_TEXT]);
    const { model, state, names } = setup(store);
    await model.start();
    expect(await model.remove('id-B')).toBeNull();
    expect(names()).toEqual(['A', 'C']);
    expect(await store.board('id-B')).toBeNull();
    expect((await model.remove('id-A'))?.info.name).toBe('C');
    expect(state().current).toBe('id-C');
    const fresh = await model.remove('id-C');
    expect(fresh?.info.name).toBe(NEW_BOARD_NAME);
    expect(names()).toEqual([NEW_BOARD_NAME]);
    expect(await store.boards()).toHaveLength(1);
  });

  it('DELETE: a save under way when the open board is deleted is done first, and brings nothing back', async () => {
    const store = await storeWith(['A', SAMPLE_TEXT], ['B', SAMPLE_TEXT]);
    const { model, show } = setup(store);
    const slow = slowWrites(store);
    const a = await model.start();
    show(a);
    model.changed('id-A', asScene(a.scene, 1), VIEW);
    await vi.advanceTimersByTimeAsync(SAVE_MS); // its save is under way
    expect(slow.held.length).toBeGreaterThan(0);
    model.changed('id-A', asScene(a.scene, 2), VIEW); // and another is due
    const removing = model.remove('id-A');
    await slow.release();
    await vi.advanceTimersByTimeAsync(SAVE_MS + PICTURE_MS);
    await slow.release();
    expect((await removing)?.info.name).toBe('B');
    expect(await store.board('id-A')).toBeNull();
    expect((await store.boards()).map(({ name }) => name)).toEqual(['B']);
  });

  it("Delete: the open board isn't saved again after it is gone", async () => {
    const store = await storeWith(['A', SAMPLE_TEXT], ['B', SAMPLE_TEXT]);
    const { model, show } = setup(store);
    const a = await model.start();
    show(a);
    model.changed('id-A', asScene(a.scene, 1), VIEW);
    await model.remove('id-A');
    await vi.advanceTimersByTimeAsync(SAVE_MS + PICTURE_MS);
    expect(await store.board('id-A')).toBeNull();
    expect((await store.boards()).map(({ name }) => name)).toEqual(['B']);
  });

  it('Import: drawings as boards named after their files, the last one open; others refused', async () => {
    const { model, state, names } = setup(await storeWith(['Plan', SAMPLE_TEXT]));
    await model.start();
    const { opened, refused } = await model.importDrawings([
      { name: 'Plan.excalidraw', text: SAMPLE_TEXT },
      { name: 'notes.txt', text: 'not a drawing' },
      { name: 'Checkout.json', text: SAMPLE_TEXT },
    ]);
    expect(refused).toEqual(['"notes.txt" isn\'t an Excalidraw drawing.']);
    expect(names().sort()).toEqual(['Checkout', 'Plan', 'Plan 2']);
    expect(opened?.info.name).toBe('Checkout');
    expect(state().current).toBe(opened?.info.id);
    const blank = await model.importDrawings([{ name: 'Empty.json', text: '  \n' }]);
    expect(blank).toEqual({ opened: null, refused: ['"Empty.json" isn\'t an Excalidraw drawing.'] });
    const none = await model.importDrawings([{ name: 'Sticky.excalidraw', text: UNREADABLE }]);
    expect(none.opened).toBeNull();
    expect(none.refused).toEqual([
      '"Sticky.excalidraw" has parts this version of Excalidraw doesn\'t open: open it on excalidraw.com.',
    ]);
    expect(state().current).toBe(opened?.info.id);
  });

  it('Download: the open board as it is now, another as saved', async () => {
    const { model, show } = setup(await storeWith(['A', SAMPLE_TEXT], ['B', EMPTY_SCENE]));
    const a = await model.start();
    show(a);
    model.changed('id-A', asScene(a.scene, 1), VIEW);
    const file = await model.download('id-A');
    expect(file?.name).toBe('A');
    expect(parse(file?.text ?? '').elements[0]?.version).toBe((SAMPLE.elements[0]?.version ?? 1) + 1);
    expect(await model.download('id-B')).toEqual({ name: 'B', text: EMPTY_SCENE });
  });
});

describe('TABS: two tabs, one browser', () => {
  async function twoTabs() {
    const store = await storeWith(['A', SAMPLE_TEXT], ['B', SAMPLE_TEXT]);
    const one = setup(store);
    const two = setup(store);
    one.show(await one.model.start());
    two.show(await two.model.start());
    return { one, two };
  }

  it('lists the boards another tab added, renamed or deleted', async () => {
    const { one, two } = await twoTabs();
    await one.model.create();
    await one.model.rename('id-B', 'Renamed');
    await one.model.remove('id-A'); // open in tab two
    expect(await two.model.refresh()).toBeNull();
    expect(two.names().sort()).toEqual(['A', 'Renamed', NEW_BOARD_NAME]); // A stays while open there
  });

  it('shows the open board again when another tab saved it, unless this tab has a change of its own', async () => {
    const { one, two } = await twoTabs();
    const board = await one.store.board('id-A');
    const scene = parse(board?.text ?? '');
    one.tick(1000);
    one.model.changed('id-A', asScene(scene, 3), VIEW);
    await one.model.flush();
    const again = await two.model.refresh();
    expect(again?.scene.elements[0]?.version).toBe((SAMPLE.elements[0]?.version ?? 1) + 3);

    if (!again) throw new Error('not shown again');
    two.show(again);
    two.model.changed('id-A', asScene(again.scene, 1), VIEW); // tab two's own change, not saved yet
    one.tick(1000);
    one.model.changed('id-A', asScene(scene, 7), VIEW);
    await one.model.flush();
    expect(await two.model.refresh()).toBeNull(); // saved now: tab two's change stands
  });

  it("keeps another tab's new name when this one saves, and a picture keeps the edit time", async () => {
    const { one, two } = await twoTabs();
    await one.model.rename('id-A', 'Renamed in one');
    const scene = parse((await two.store.board('id-A'))?.text ?? '');
    two.tick(5000);
    two.model.changed('id-A', asScene(scene, 1), VIEW);
    await two.model.flush(); // tab two still calls it "A"
    const [stored] = (await one.store.boards()).filter(({ id }) => id === 'id-A');
    expect(stored?.name).toBe('Renamed in one');
    expect(stored?.updated).toBe(1_005_000);
    one.tick(1000);
    await vi.advanceTimersByTimeAsync(PICTURE_MS); // tab one's picture of A, with its older edit time
    const [after] = (await one.store.boards()).filter(({ id }) => id === 'id-A');
    expect(after?.updated).toBe(1_005_000);
    expect(after?.name).toBe('Renamed in one'); // tab two's picture, too, wrote only its picture
    expect(after?.thumbnail).toBe('data:image/png;base64,PICTURE');
  });

  it("keeps another tab's later edit when this one renames the board", async () => {
    const { one, two } = await twoTabs();
    const scene = parse((await two.store.board('id-A'))?.text ?? '');
    two.tick(5000);
    two.model.changed('id-A', asScene(scene, 1), VIEW);
    await two.model.flush();
    await one.model.rename('id-A', 'Renamed in one'); // tab one still has A's older edit time
    const [stored] = (await one.store.boards()).filter(({ id }) => id === 'id-A');
    expect(stored).toMatchObject({ name: 'Renamed in one', updated: 1_005_000 });
  });

  it('shows another tab’s version even after a selection reported while it was read', async () => {
    const { one, two } = await twoTabs();
    const scene = parse((await one.store.board('id-A'))?.text ?? '');
    one.tick(1000);
    one.model.changed('id-A', asScene(scene, 3), VIEW);
    await one.model.flush();
    const read = two.store.board.bind(two.store);
    let selectDuringRead = true;
    two.store.board = async (id) => {
      const kept = await read(id);
      if (selectDuringRead) {
        selectDuringRead = false;
        two.model.changed('id-A', asScene(scene, 0), MOVED); // a selection or a scroll: no change
      }
      return kept;
    };
    const again = await two.model.refresh();
    expect(again?.scene.elements[0]?.version).toBe((SAMPLE.elements[0]?.version ?? 1) + 3);
  });

  it("shows another tab's version saved within the same millisecond as this tab's", async () => {
    const { one, two } = await twoTabs(); // their clocks read the same
    const scene = parse((await one.store.board('id-A'))?.text ?? '');
    two.model.changed('id-A', asScene(scene, 1), VIEW);
    await two.model.flush();
    one.model.changed('id-A', asScene(scene, 2), VIEW);
    await one.model.flush(); // same edit time as tab two's save
    const again = await two.model.refresh();
    expect(again?.scene.elements[0]?.version).toBe((SAMPLE.elements[0]?.version ?? 1) + 2);
  });

  it("keeps this tab's change that the browser refused, rather than show another tab's", async () => {
    const { one, two } = await twoTabs();
    const scene = parse((await one.store.board('id-A'))?.text ?? '');
    two.model.changed('id-A', asScene(scene, 1), VIEW);
    one.tick(1000);
    one.model.changed('id-A', asScene(scene, 7), VIEW);
    await one.model.flush();
    one.store.full.value = true; // tab two's change can't be saved now
    expect(await two.model.refresh()).toBeNull();
    expect(two.state().status).toBe('failed');
  });
});
