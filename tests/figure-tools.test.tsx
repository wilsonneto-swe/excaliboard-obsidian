// The toolbar's figures (src/figure-tools.tsx) with a stand-in for Excalidraw's imperative API: their buttons in the
// places of the diamond and the ellipse, keys 3 and 4, placing a figure with a click or a drag, and its name.
import { CaptureUpdateAction, setCustomTextMetricsProvider } from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { AppState, PointerDownState } from '@excalidraw/excalidraw/types';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FigureTools,
  figureForKey,
  figuresInBar,
  isPhoneLayout,
  keysOf,
  menuOf,
  phoneFigures,
  roomOf,
} from '../src/figure-tools';
import {
  DEFAULT_TOOLBAR_MODE,
  TOOLBAR_MODES,
  TOOLBAR_MODE_IDS,
  isToolbarMode,
  type ToolbarMode,
} from '../src/modes';
import { FIGURE_KINDS } from '../src/figures';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no canvas to measure text with: here a character is half as wide as its font is tall.
setCustomTextMetricsProvider({ getLineWidth: (text, font) => text.length * Number.parseFloat(font) * 0.5 });

type Tool = AppState['activeTool'];
type State = Record<string, unknown> & {
  activeTool: Tool;
  selectedElementIds: Record<string, true>;
  selectedGroupIds: Record<string, boolean>;
  editingGroupId: string | null;
};

/**
 * Excalidraw as figure-tools.tsx sees it: its state, its scene and the calls that change them; `mode` is the
 * toolbar's (System design, simple, by default).
 */
function setup(overrides: Record<string, unknown> & { mode?: ToolbarMode } = {}) {
  const { mode, ...appState } = overrides;
  let elements: ExcalidrawElement[] = [];
  const state: State = {
    activeTool: { type: 'selection', customType: null, locked: false, lastActiveTool: null },
    viewModeEnabled: false,
    newElement: null,
    selectionElement: null,
    selectedElementsAreBeingDragged: false,
    editingTextElement: null,
    openDialog: null,
    selectedElementIds: {},
    selectedGroupIds: {},
    editingGroupId: null,
    width: 1200,
    height: 800,
    zoom: { value: 1 },
    scrollX: 0,
    scrollY: 0,
    offsetLeft: 0,
    offsetTop: 0,
    gridModeEnabled: false,
    gridSize: 20,
    currentItemStrokeColor: '#1e1e1e',
    currentItemBackgroundColor: 'transparent',
    currentItemFillStyle: 'solid',
    currentItemStrokeWidth: 2,
    currentItemStrokeStyle: 'solid',
    currentItemRoughness: 1,
    currentItemOpacity: 100,
    currentItemFontFamily: 5,
    currentItemFontSize: 20,
    currentItemRoundness: 'round',
    ...appState,
  };
  const updates: { elements?: ExcalidrawElement[]; appState?: Record<string, unknown>; captureUpdate?: string }[] = [];
  const api = {
    getAppState: () => state,
    getSceneElements: () => elements.filter((el) => !el.isDeleted),
    getSceneElementsIncludingDeleted: () => elements,
    updateScene(data: (typeof updates)[number]) {
      updates.push(data);
      if (data.elements) elements = data.elements;
      if (data.appState) Object.assign(state, data.appState);
    },
    setActiveTool: vi.fn((tool: { type: string; customType?: string }) => {
      state.activeTool = { type: tool.type, customType: tool.customType ?? null, locked: false } as Tool;
    }),
    setCursor: vi.fn(),
  };
  const container = document.body.appendChild(document.createElement('div'));
  const editor = container.appendChild(document.createElement('div'));
  editor.className = 'excalidraw';
  const keys: string[] = [];
  editor.addEventListener('keydown', (event) => keys.push(event.key));
  const tools = new FigureTools(container, () => api as never);
  if (mode) tools.mode = mode;
  /** A click (or a drag to `to`, in screen pixels) with the figure tool that is active, Cmd/Ctrl held if `free`. */
  const place = (x: number, y: number, to?: { x: number; y: number; shiftKey?: boolean }, free = false) => {
    const tool = state.activeTool;
    tools.onPointerDown(tool, { origin: { x, y }, withCmdOrCtrl: free } as PointerDownState);
    if (to) {
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: to.x, clientY: to.y, shiftKey: !!to.shiftKey }));
      vi.advanceTimersToNextFrame();
    }
    tools.onPointerUp(tool);
  };
  return { tools, api, state, updates, editor, keys, place, elements: () => elements, container };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('TOOLBAR', () => {
  const markup = (node: unknown) => renderToStaticMarkup(<>{node}</>);

  const ids = (node: unknown) => [...markup(node).matchAll(/data-testid="toolbar-([^"]+)"/g)].map(([, id]) => id);

  it("puts System design's main figures after the rectangle, in the diamond's place, drawn as Excalidraw's", () => {
    expect(DEFAULT_TOOLBAR_MODE).toBe('system-design');
    const { tools } = setup({ width: 1400 });
    expect(tools.mode).toBe('system-design');
    const bar = markup(tools.renderShape('diamond'));
    expect(ids(tools.renderShape('diamond'))).toEqual([
      'database',
      'message',
      'event',
      'queue',
      'topic',
      'user',
      'phone',
      'browser',
      'llm',
      'agent',
      'more-figures',
    ]);
    expect(bar).toContain('title="Database — D or 3"');
    expect(bar).toContain('aria-keyshortcuts="D 3"');
    expect(bar).toContain('title="Phone — Shift+M"');
    const labels = [...bar.matchAll(/class="ToolIcon__keybinding">([^<]*)</g)].map(([, label]) => label);
    expect(labels).toEqual(['3', '4', 'U', 'B']); // a key with Shift is in the tooltip only
    expect(tools.renderShape('ellipse')).toBeNull(); // its place stays empty
    for (const shape of ['selection', 'rectangle', 'arrow', 'line', 'freedraw', 'text', 'image', 'eraser'])
      expect(tools.renderShape(shape), shape).toBeUndefined(); // Excalidraw draws its own
  });

  it('ends the toolbar with the menu of every other figure, drawn like Excalidraw\'s "More tools", before it', () => {
    const { tools } = setup({ width: 1400 });
    const bar = markup(tools.renderShape('diamond'));
    // The figures too specific for the bar, in the mode's order.
    expect(bar).toContain('title="More figures: Table, Stream, Model, Neural net, Agent loop"');
    expect(bar).toContain('App-toolbar__extra-tools-trigger');
    // Drawn in the diamond's place, and put at the end of Excalidraw's toolbar, a grid, by styles.css.
    expect(bar).toContain('class="excaliboard-more-figures excaliboard-more-figures--end"');
    // One mode, System design, with every figure: nothing to switch, and no button for it.
    expect(TOOLBAR_MODE_IDS).toEqual(['system-design']);
    expect(TOOLBAR_MODES['system-design'].title).toBe('System design');
    expect([...TOOLBAR_MODES['system-design'].figures].sort()).toEqual([...FIGURE_KINDS].sort());
    expect(bar).not.toContain('excaliboard-mode');
    expect(menuOf('system-design', TOOLBAR_MODES['system-design'].bar)).toEqual([
      { title: null, kinds: ['table', 'stream', 'model', 'network', 'loop'] },
    ]);
    expect([isToolbarMode('system-design'), isToolbarMode('system-design-simple'), isToolbarMode(undefined)]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('folds what the bar has no room for into the menu, in the mode\'s order; an open sidebar takes room', () => {
    const inBar = (width: number, extra: Record<string, unknown> = {}) =>
      ids(setup({ width, ...extra }).tools.renderShape('diamond')).filter((id) => id !== 'more-figures').length;
    expect([1400, 1240, 1239, 1000, 840, 839].map((width) => figuresInBar(width, 10))).toEqual([10, 10, 9, 4, 0, 0]);
    expect(inBar(1000)).toBe(4);
    expect(markup(setup({ width: 1000 }).tools.renderShape('diamond'))).toContain(
      'title="More figures: Table, Topic, Stream, User, Phone, Browser, Model, Neural net, LLM, Agent, Agent loop"',
    );
    expect(inBar(1100)).toBe(6);
    expect(inBar(1100, { openSidebar: { name: 'boards' } })).toBe(0);
    expect(roomOf({ width: 1400, openSidebar: { name: 'library' } })).toBe(1098);
    expect(roomOf({ width: 1400, openSidebar: null })).toBe(1400);
  });

  it("shows on the menu's button the figure in use when it has no button, picked there or by its key", () => {
    const { tools, state } = setup({ width: 1400 });
    const BUTTON = /<button[^>]*more-figures[^>]*>([\s\S]*?)<\/button>/;
    const trigger = () => BUTTON.exec(markup(tools.renderShape('diamond')));
    const more = trigger()?.[1];
    expect(trigger()?.[0]).not.toContain('--selected');
    expect(tools.onKeyDown(new KeyboardEvent('keydown', { key: 'T', shiftKey: true }))).toBe(true);
    expect(state.activeTool).toMatchObject({ type: 'custom', customType: 'table' });
    expect(trigger()?.[1]).not.toBe(more);
    expect(trigger()?.[0]).toContain('App-toolbar__extra-tools-trigger--selected');
    state.activeTool = { type: 'custom', customType: 'database', locked: false, lastActiveTool: null }; // a button
    expect(trigger()?.[1]).toBe(more);
    expect(trigger()?.[0]).not.toContain('--selected');
  });

  it("puts the mode's first figures in the diamond's and the ellipse's places in the phone layout, then a menu", () => {
    const phone = setup({ width: 600 }).tools;
    expect(phone.renderShape('rectangle')).toBeUndefined(); // Excalidraw's own, in its toolbar
    expect(ids(phone.renderShape('diamond'))).toEqual(['database']);
    expect(ids(phone.renderShape('ellipse'))).toEqual(['message', 'more-figures']);
    expect(ids(setup({ width: 400 }).tools.renderShape('ellipse'))).toEqual(['more-figures']);
    const { bar } = TOOLBAR_MODES['system-design'];
    expect([phoneFigures(bar, 490), phoneFigures(bar, 489)]).toEqual([['database', 'message'], ['database']]);
    // The menu stays in its place: the phone layout's toolbar has no room at its end.
    const menu = markup(phone.renderShape('ellipse'));
    expect(menu).toContain(
      'title="More figures: Table, Event, Queue, Topic, Stream, User, Phone, Browser, Model, Neural net, LLM, Agent, ' +
        'Agent loop"',
    );
    expect(menu).not.toContain('excaliboard-more-figures--end');
    // Excalidraw's phone layout: narrower than 730 px, or lower than 500 px and narrower than 1000.
    expect([isPhoneLayout(729, 800), isPhoneLayout(730, 800), isPhoneLayout(999, 499), isPhoneLayout(1000, 499)]).toEqual([
      true,
      false,
      true,
      false,
    ]);
  });

  it("keeps the menu's list in the editor, above the bars at its foot, scrolling, in a short editor (a split pane)", () => {
    const { tools, editor } = setup({ width: 800, height: 350 }); // the phone layout: 13 figures in the menu
    const host = editor.appendChild(document.createElement('div')); // in Excalidraw's container, as the toolbar is
    const bar = (name: string) => editor.appendChild(Object.assign(document.createElement('div'), { className: name }));
    // The editor is 350 px high, and the list starts 60 px down, between 300 and 500 px across.
    const rects = new Map<Element, Partial<DOMRect>>([[editor, { top: 0, bottom: 350, left: 0, right: 800 }]]);
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
    rect.mockImplementation(function (this: HTMLElement) {
      const list = { top: 60, bottom: 500, left: 300, right: 500, height: 440 };
      return (this.classList.contains('dropdown-menu-container') ? list : (rects.get(this) ?? {})) as DOMRect;
    });
    const root = createRoot(host);
    const open = () => {
      act(() => root.render(<>{tools.renderShape('ellipse')}</>));
      act(() => host.querySelector<HTMLElement>('[data-testid="toolbar-more-figures"]')?.click());
      const height = host.querySelector<HTMLElement>('.dropdown-menu-container')?.style.maxHeight;
      act(() => host.querySelector<HTMLElement>('[data-testid="toolbar-more-figures"]')?.click()); // closed again
      return height;
    };
    expect(open()).toBe('282px'); // 350 - 60 - 8
    // The phone layout's toolbar at the editor's foot, which Excalidraw draws over the menu; the zoom, off to the side.
    rects.set(bar('App-toolbar-content'), { top: 288, bottom: 336, left: 0, right: 800, height: 48 });
    rects.set(bar('layer-ui__wrapper__footer-left'), { top: 200, bottom: 240, left: 0, right: 200, height: 40 });
    expect(open()).toBe('220px'); // 288 - 60 - 8
    act(() => root.unmount());
    rect.mockRestore();
  });

  it('picks a figure in the menu, which closes, and gives the keys back to the editor', () => {
    const { tools, state, container, editor } = setup({ width: 1400 });
    editor.classList.add('excalidraw-container'); // Excalidraw's, which hears the keys
    editor.tabIndex = 0;
    const host = container.appendChild(document.createElement('div'));
    const root = createRoot(host);
    act(() => root.render(<>{tools.renderShape('diamond')}</>));
    const click = (testid: string) => act(() => host.querySelector<HTMLElement>(`[data-testid="${testid}"]`)?.click());
    const texts = (selector: string) => [...host.querySelectorAll(selector)].map((el) => el.textContent);
    click('toolbar-more-figures');
    expect(texts('.dropdown-menu-item__text')).toEqual(['Table', 'Stream', 'Model', 'Neural net', 'Agent loop']);
    expect(texts('.dropdown-menu-group-title')).toEqual([]); // one mode's figures: no titles
    click('toolbar-loop');
    expect(state.activeTool).toMatchObject({ type: 'custom', customType: 'loop' });
    expect(texts('.dropdown-menu-item__text')).toEqual([]);
    expect(document.activeElement).toBe(editor);
    act(() => root.unmount());
  });

  it("gives each editor's buttons a radio group of their own, so that two open drawings don't untick each other", () => {
    const group = (node: unknown) => /name="([^"]+)"/.exec(markup(node))?.[1];
    const [first, second] = [setup().tools, setup().tools];
    expect(group(first.renderShape('diamond'))).toBeDefined();
    expect(group(first.renderShape('diamond'))).not.toBe(group(second.renderShape('diamond')));
    const phone = setup({ width: 600 }).tools;
    expect(group(phone.renderShape('diamond'))).toBe(group(phone.renderShape('ellipse')));
  });

  it('shows the figure in use as the selected tool', () => {
    const { tools, state } = setup();
    expect(markup(tools.renderShape('diamond'))).not.toContain('checked');
    state.activeTool = { type: 'custom', customType: 'database', locked: false, lastActiveTool: null };
    expect(markup(tools.renderShape('diamond'))).toContain('checked=""');
    expect(markup(tools.renderShape('ellipse'))).not.toContain('checked');
  });

  it('selects a figure with its key, as a custom tool, and takes the key from Excalidraw', () => {
    const { tools, api } = setup();
    for (const [init, kind] of [
      [{ key: '3' }, 'database'],
      [{ key: 'd' }, 'database'],
      [{ key: '4' }, 'message'],
      [{ key: 'm' }, 'message'],
      [{ key: 'Q', shiftKey: true }, 'queue'],
      [{ key: 'E', shiftKey: true }, 'event'],
      [{ key: 'T', shiftKey: true }, 'table'],
      [{ key: 'u' }, 'user'],
      [{ key: 'P', shiftKey: true }, 'topic'],
      [{ key: 'K', shiftKey: true }, 'stream'],
      [{ key: 'M', shiftKey: true }, 'phone'],
      [{ key: 'b' }, 'browser'],
      [{ key: 'I', shiftKey: true }, 'model'],
      [{ key: 'n' }, 'network'],
      [{ key: 'L', shiftKey: true }, 'llm'],
      [{ key: 'A', shiftKey: true }, 'agent'],
      [{ key: 'O', shiftKey: true }, 'loop'],
      [{ key: '3', shiftKey: true }, 'database'], // a French keyboard types its digits with Shift
      [{ key: 'U' }, 'user'], // with Caps Lock on
      [{ key: 'q', shiftKey: true }, 'queue'], // with Caps Lock on, and Shift
    ] as const) {
      const event = new KeyboardEvent('keydown', { ...init, cancelable: true });
      expect(tools.onKeyDown(event), JSON.stringify(init)).toBe(true);
      expect(event.defaultPrevented).toBe(true);
      expect(api.setActiveTool).toHaveBeenLastCalledWith({ type: 'custom', customType: kind });
    }
    expect(api.setCursor).toHaveBeenCalledWith('crosshair');
  });

  it('leaves Excalidraw its own keys: Q, E, T, P, O, L, A and I alone, Shift with D or U, and keys with Cmd, Ctrl or Alt', () => {
    const { tools, api } = setup();
    for (const init of [
      { key: 'q' }, // locks the tool
      { key: 'e' }, // the eraser
      { key: 't' }, // the text
      { key: 'p' }, // the pencil
      { key: 'o' }, // the ellipse, which has no button
      { key: 'l' }, // the line
      { key: 'a' }, // the arrow
      { key: 'i' }, // the eyedropper
      { key: '5' },
      { key: 'D', shiftKey: true },
      { key: 'U', shiftKey: true },
      { key: 'L', shiftKey: true, ctrlKey: true }, // Excalidraw locks the selection
      { key: '#', shiftKey: true }, // Shift+3 on a US keyboard: Excalidraw's zoom to the selection
      { key: '3', metaKey: true },
      { key: 'd', ctrlKey: true },
      { key: 'm', altKey: true },
    ])
      expect(tools.onKeyDown(new KeyboardEvent('keydown', init)), JSON.stringify(init)).toBe(false);
    expect(api.setActiveTool).not.toHaveBeenCalled();
  });

  it("gives every figure its own keys, written as Excalidraw writes a tool's", () => {
    expect(FIGURE_KINDS.map(keysOf)).toEqual([
      'D or 3',
      'M or 4',
      'Shift+Q',
      'Shift+E',
      'Shift+T',
      'U',
      'Shift+P',
      'Shift+K',
      'Shift+M',
      'B',
      'Shift+I',
      'N',
      'Shift+L',
      'Shift+A',
      'Shift+O',
    ]);
    // No two figures share a key, and each key selects its figure.
    const keys = FIGURE_KINDS.map(keysOf).flatMap((keys) => keys.split(' or '));
    expect(new Set(keys).size).toBe(keys.length);
    for (const kind of FIGURE_KINDS)
      for (const key of keysOf(kind).split(' or ')) {
        const shift = key.startsWith('Shift+');
        expect(figureForKey(shift ? key.slice('Shift+'.length) : key.toLowerCase(), shift), key).toBe(kind);
      }
  });

  it('leaves 3 and 4 to Excalidraw in view mode, and while a shape is drawn, a text typed or a dialog open', () => {
    for (const busy of [
      { viewModeEnabled: true },
      { newElement: {} },
      { selectionElement: {} },
      { selectedElementsAreBeingDragged: true },
      { editingTextElement: {} },
      { openDialog: { name: 'help' } },
    ]) {
      const { tools, api } = setup(busy);
      expect(tools.onKeyDown(new KeyboardEvent('keydown', { key: '3' })), JSON.stringify(busy)).toBe(false);
      expect(api.setActiveTool).not.toHaveBeenCalled();
    }
  });
});

describe('PLACE', () => {
  it('puts a figure at its size, centred on a click, for Excalidraw to record as one undo step', () => {
    const { tools, updates, elements, place } = setup();
    tools.select('database');
    place(300, 200);
    expect(updates).toHaveLength(1);
    expect(updates[0]?.captureUpdate).toBe(CaptureUpdateAction.EVENTUALLY);
    const [, lid, body] = elements();
    expect(lid).toMatchObject({ type: 'ellipse', x: 240, y: 130, width: 120 });
    expect(body).toMatchObject({ type: 'rectangle', x: 240, width: 120, opacity: 0 });
    expect(body!.y + body!.height).toBe(270);
  });

  it('puts its corner on the grid when the grid is on, and keeps what the drawing had', () => {
    const { tools, api, elements, place } = setup({ gridModeEnabled: true });
    api.updateScene({ elements: [{ id: 'mine', type: 'rectangle', isDeleted: false } as ExcalidrawElement] });
    tools.select('user');
    place(305, 207);
    expect(elements()[0]?.id).toBe('mine');
    expect(elements()[1]).toMatchObject({ type: 'rectangle', x: 280, y: 160, width: 40, height: 80 });
  });

  it('leaves the grid alone when Cmd/Ctrl is held, as Excalidraw does for its own shapes', () => {
    const { tools, elements, place } = setup({ gridModeEnabled: true });
    tools.select('user');
    place(305, 207, undefined, true);
    expect(elements()[0]).toMatchObject({ type: 'rectangle', x: 285, y: 167 });
  });

  it('sizes a figure with a drag, drawing it as it grows, in place of its last size', () => {
    const { tools, elements, place } = setup();
    tools.select('queue');
    place(100, 100, { x: 400, y: 180 });
    const bodies = elements().filter((el) => el.type === 'rectangle');
    expect(bodies).toEqual([expect.objectContaining({ x: 100, y: 100, width: 300, height: 80 })]);
  });

  it('keeps its proportions when the drag holds Shift', () => {
    const { tools, elements, place } = setup();
    tools.select('user');
    place(100, 100, { x: 130, y: 300, shiftKey: true });
    expect(elements()[0]).toMatchObject({ type: 'rectangle', x: 100, y: 100, width: 100, height: 200 });
  });

  it('leaves a pointer on the canvas alone with any other tool', () => {
    const { tools, updates } = setup();
    const rectangle = { type: 'rectangle', customType: null, locked: false, lastActiveTool: null } as Tool;
    tools.onPointerDown(rectangle, { origin: { x: 0, y: 0 } } as PointerDownState);
    tools.onPointerUp(rectangle);
    expect(updates).toEqual([]);
  });
});

describe('NAME', () => {
  it('opens the name of a figure just placed with Enter, once Excalidraw is done with the pointer', () => {
    const { tools, state, keys, place, elements } = setup();
    tools.select('database');
    place(300, 200);
    expect(keys).toEqual([]);
    vi.runAllTimers();
    const body = elements().find((el) => el.type === 'rectangle')!;
    expect(state.selectedElementIds).toEqual({ [body.id]: true });
    expect(state.editingGroupId).toBe(body.groupIds[0]);
    expect(keys).toEqual(['Enter']); // Excalidraw's key for typing the label of the selected shape
  });

  it('selects the whole figure when the typing ends with Escape, as a new rectangle is selected', () => {
    const { tools, state, place, elements } = setup();
    tools.select('user');
    place(300, 200);
    vi.runAllTimers();
    const name = elements().find((el) => el.type === 'text')!;
    tools.onChange({ ...state, editingTextElement: name, selectedElementIds: {} } as unknown as AppState);
    tools.onChange({
      ...state,
      editingTextElement: null,
      selectedElementIds: { [name.id]: true },
    } as unknown as AppState);
    vi.runAllTimers();
    const groupId = name.groupIds[0]!;
    expect(state.selectedGroupIds).toEqual({ [groupId]: true });
    expect(Object.keys(state.selectedElementIds).sort()).toEqual(
      elements()
        .map((el) => el.id)
        .sort(),
    );
    expect(state.editingGroupId).toBeNull();
  });

  it('leaves the selection to a click that ended the typing', () => {
    const { tools, state, updates, place, elements } = setup();
    tools.select('database');
    place(300, 200);
    vi.runAllTimers();
    const label = elements().find((el) => el.type === 'text')!;
    tools.onChange({ ...state, editingTextElement: label } as unknown as AppState);
    const count = updates.length;
    tools.onChange({ ...state, editingTextElement: null, selectedElementIds: { other: true } } as unknown as AppState);
    vi.runAllTimers();
    expect(updates).toHaveLength(count);
  });

  it('places figures one after another without opening their names while the tool is locked', () => {
    const { tools, state, keys, place, elements } = setup();
    tools.select('event');
    state.activeTool = { ...state.activeTool, locked: true };
    place(100, 100);
    place(300, 100);
    vi.runAllTimers();
    expect(keys).toEqual([]);
    expect(
      elements()
        .filter((el) => el.type === 'text')
        .map((el) => el.text),
    ).toEqual(['Event', 'Event']);
  });

  it('opens nothing when the figure is gone before its name could open (undone at once)', () => {
    const { tools, api, keys, place } = setup();
    tools.select('database');
    place(300, 200);
    api.updateScene({ elements: [] });
    vi.runAllTimers();
    expect(keys).toEqual([]);
  });
});
