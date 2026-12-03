// The web version's drawings (web/drawing.ts) and its welcome drawing: which texts open as drawings, keeping a drawing
// as it changes, what a link on a shape does, and a welcome drawing that opens as it is and lists the figures' real keys.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { checkScene } from '../src/editor';
import { SOURCE } from '../src/constants';
import { keysOf } from '../src/figure-tools';
import { FIGURES, FIGURE_KINDS } from '../src/figures';
import { parseScene, type SceneData } from '../src/scene';
import { Keeper, linkTarget, sceneOf, type DrawingStore } from '../web/drawing';

const WELCOME_TEXT = readFileSync('web/welcome.excalidraw', 'utf8');
const parsed = parseScene(WELCOME_TEXT);
if (!parsed.ok) throw new Error(parsed.error);
const WELCOME = parsed.scene;
const SAMPLE = parseScene(readFileSync('tests/fixtures/sample.excalidraw', 'utf8'));
if (!SAMPLE.ok) throw new Error(SAMPLE.error);

describe('a text as a drawing', () => {
  it('opens a drawing this Excalidraw opens as it is', () => {
    const scene = sceneOf(JSON.stringify(SAMPLE.scene));
    expect(scene?.elements.map((el) => el.id)).toEqual(SAMPLE.scene.elements.map((el) => el.id));
  });

  it("doesn't open what isn't a drawing, or a drawing it would cut", () => {
    const unknown = {
      ...SAMPLE.scene,
      elements: [{ id: 'note', type: 'stickynote', x: 0, y: 0 }],
    } as unknown as SceneData;
    for (const text of ['{"type": "excalidraw", "elements": [', JSON.stringify(unknown), '"nothing"'])
      expect(sceneOf(text), text).toBeNull();
  });
});

describe('KEEP: keeping the drawing as it changes', () => {
  /** A store that records what it was given and stores it unless told it is full. */
  const fakeStore = () => {
    const writes: string[] = [];
    let full = false;
    const store: DrawingStore = {
      text: (text) => (writes.push(`text:${text}`), Promise.resolve(!full)),
      view: (view) => (writes.push(`view:${view.zoom}`), Promise.resolve(!full)),
    };
    return { store, writes, fill: (value: boolean) => (full = value) };
  };
  const view = (zoom: number) => ({ scrollX: 0, scrollY: 0, zoom });

  it('writes the drawing when it changed and the view when it moved, nothing else', async () => {
    const { store, writes } = fakeStore();
    const keeper = new Keeper(store, () => {});
    await keeper.keep('a', () => 'A', view(1));
    await keeper.keep('a', () => 'A', view(1)); // nothing changed
    await keeper.keep('a', () => 'A', view(2)); // scrolled or zoomed: the view only
    await keeper.keep('b', () => 'B', view(2)); // an edit: the drawing only
    expect(writes).toEqual(['text:A', 'view:1', 'view:2', 'text:B']);
  });

  it('keeps one change at a time, so that a change undone while its write was pending is kept again', async () => {
    const writes: string[] = [];
    const pending: ((stored: boolean) => void)[] = [];
    const store: DrawingStore = {
      text: (text) => (writes.push(text), new Promise((resolve) => pending.push(resolve))),
      view: () => Promise.resolve(true),
    };
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
    const keeper = new Keeper(store, () => {});
    const first = keeper.keep('a', () => 'A', null);
    await flush();
    pending.shift()?.(true);
    await first; // A is kept
    const edit = keeper.keep('b', () => 'B', null); // an edit to B, whose write is slow...
    const undo = keeper.keep('a', () => 'A', null); // ...and undone before it is stored
    await flush();
    pending.shift()?.(true);
    await edit;
    await flush();
    pending.shift()?.(true);
    await undo;
    expect(writes).toEqual(['A', 'B', 'A']); // the browser keeps A, which the editor shows
  });

  it('counts a drawing as it was opened as kept, so that opening it writes nothing', async () => {
    const { store, writes } = fakeStore();
    const keeper = new Keeper(store, () => {});
    keeper.settle('a', view(1));
    expect(keeper.isKept('a')).toBe(true);
    await keeper.keep('a', () => 'A', view(1));
    expect(writes).toEqual([]);
    await keeper.keep('b', () => 'B', view(1));
    expect(writes).toEqual(['text:B']);
    expect(keeper.isKept('b')).toBe(true);
  });

  it('writes a change undone back to the stored drawing, after the browser refused the change', async () => {
    const { store, writes, fill } = fakeStore();
    const keeper = new Keeper(store, () => {});
    await keeper.keep('a', () => 'A', null); // stored
    fill(true);
    await keeper.keep('b', () => 'B', null); // refused: the page keeps B in memory meanwhile
    fill(false);
    await keeper.keep('a', () => 'A', null); // undone back to A, which must replace B
    expect(writes).toEqual(['text:A', 'text:B', 'text:A']);
    expect(keeper.isKept('a')).toBe(true);
  });

  it('counts a write the browser refused as not kept: tries again, and warns once until a write succeeds', async () => {
    const { store, writes, fill } = fakeStore();
    const warn = vi.fn();
    const keeper = new Keeper(store, warn);
    fill(true);
    await keeper.keep('a', () => 'A', null);
    await keeper.keep('a', () => 'A', null); // the same drawing, written again: it wasn't kept
    expect(writes).toEqual(['text:A', 'text:A']);
    expect(warn).toHaveBeenCalledOnce();
    fill(false);
    await keeper.keep('a', () => 'A', null);
    await keeper.keep('a', () => 'A', null);
    expect(writes).toHaveLength(3); // kept now, so not written again
    fill(true);
    await keeper.keep('b', () => 'B', null);
    expect(warn).toHaveBeenCalledTimes(2); // a new failure after a success warns again
  });
});

describe('LINKS on the web', () => {
  it('open web addresses and other schemes, never a dangerous one', () => {
    expect(linkTarget('https://example.com/docs')).toEqual({ url: 'https://example.com/docs' });
    expect(linkTarget('mailto:team@example.com')).toEqual({ url: 'mailto:team@example.com' });
    expect(linkTarget(' www.example.com ')).toEqual({ url: 'https://www.example.com' });
    expect(linkTarget('example.com/docs')).toEqual({ url: 'https://example.com/docs' });
    expect(linkTarget('javascript:alert(1)')).toBeNull();
    expect(linkTarget('file:///etc/hosts')).toBeNull();
  });

  it('name a note for anything else, which only the plugin can open', () => {
    expect(linkTarget('[[Sharding]]')).toEqual({ note: 'Sharding' });
    expect(linkTarget('[[Sharding|the sharding notes]]')).toEqual({ note: 'Sharding' });
    expect(linkTarget('Sharding')).toEqual({ note: 'Sharding' });
  });
});

describe('the welcome drawing', () => {
  it('opens as it is, names Excaliboard as its source and binds every arrow at both ends', () => {
    expect(checkScene(WELCOME)).toBeNull();
    expect(WELCOME['source']).toBe(SOURCE);
    const arrows = WELCOME.elements.filter((el) => el.type === 'arrow') as unknown as Record<string, unknown>[];
    expect(arrows.length).toBeGreaterThan(0);
    for (const arrow of arrows) expect([arrow['startBinding'], arrow['endBinding']]).not.toContain(null);
  });

  it("lists every figure's key as the toolbar has it", () => {
    const texts = (WELCOME.elements as unknown as { text?: string }[]).map(({ text }) => text ?? '').join('\n');
    for (const kind of FIGURE_KINDS) {
      const key = keysOf(kind).split(' or ')[0];
      expect(texts, kind).toContain(`${key} ${FIGURES[kind].title.toLowerCase()}`);
    }
  });
});
