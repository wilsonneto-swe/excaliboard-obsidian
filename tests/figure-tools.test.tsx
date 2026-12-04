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
  FIGURE_GROUPS,
  FigureTools,
  figureForKey,
  figuresInBar,
  figuresInRow,
  isPhoneLayout,
  keysOf,
  kindsOf,
  phoneButtons,
  roomOf,
} from '../src/figure-tools';
import { DEFAULT_TOOLBAR_MODE, TOOLBAR_MODES, isToolbarMode, type ToolbarMode } from '../src/modes';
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

  it("puts all the figures in a row of their own under the toolbar, in four groups, in the diamond's place", () => {
    const { tools } = setup({ width: 1400, mode: 'system-design' });
    const row = markup(tools.renderShape('diamond'));
    expect(row).toContain('class="Island excaliboard-figures-row"');
    // The rectangle first; then, at the toolbar's end (styles.css), the mode's menu. Every figure has room.
    expect(ids(tools.renderShape('diamond'))).toEqual(['rectangle', ...FIGURE_GROUPS.flat(), 'mode']);
    expect(row).toContain('class="excaliboard-more-figures excaliboard-mode"');
    expect(FIGURE_GROUPS.map((group) => group.length)).toEqual([2, 5, 3, 5]);
    expect(row.match(/App-toolbar__divider/g)).toHaveLength(3); // between the groups
    expect(row).toContain('title="Database — D or 3"');
    expect(row).toContain('aria-keyshortcuts="D 3"');
    expect(row).toContain('title="Phone — Shift+M"');
    expect(row).toContain('title="Agent loop — Shift+O"');
    const labels = [...row.matchAll(/class="ToolIcon__keybinding">([^<]*)</g)].map(([, label]) => label);
    expect(labels).toEqual(['2', '3', '4', 'U', 'B', 'N']); // a key with Shift is in the tooltip only
    expect(row).toContain('title="Rectangle — R or 2"');
    expect(tools.renderShape('ellipse')).toBeNull(); // its place stays empty
    expect(tools.renderShape('rectangle')).toBeNull(); // in the row now
    for (const shape of ['selection', 'arrow', 'line', 'freedraw', 'text', 'image', 'eraser'])
      expect(tools.renderShape(shape), shape).toBeUndefined(); // Excalidraw draws its own
  });

  it("folds the figures the row has no room for into its last button's menu, drawn like Excalidraw's \"More tools\"", () => {
    const shown = (width: number) => ids(setup({ width, mode: 'system-design' }).tools.renderShape('diamond'));
    expect(shown(1000)).toEqual(['rectangle', ...FIGURE_GROUPS.flat().slice(0, 10), 'more-figures', 'mode']);
    expect(shown(800)).toEqual(['rectangle', 'database', 'table', 'message', 'event', 'queue', 'more-figures', 'mode']);
    expect(markup(setup({ width: 800, mode: 'system-design' }).tools.renderShape('diamond'))).toContain(
      'title="More figures: Topic, Stream, User, Phone, Browser, Model, Neural net, LLM, Agent, Agent loop"',
    );
    expect(figuresInRow(2000)).toBe(FIGURE_GROUPS.flat().length);
    expect(markup(setup({ width: 800, mode: 'system-design' }).tools.renderShape('diamond'))).toContain(
      'App-toolbar__extra-tools-trigger',
    );
    // The row stays clear of the panel Excalidraw opens on the left of a selection.
    expect([1400, 1155, 1154, 1000, 800, 730].map(figuresInRow)).toEqual([15, 15, 13, 10, 5, 4]);
  });

  it("shows on the menu's button the figure in use when it is one of its figures, or else that it holds more", () => {
    const { tools, state } = setup({ width: 800, mode: 'system-design' });
    const button = () => /<button[^>]*more-figures[^>]*>([\s\S]*?)<\/button>/.exec(markup(tools.renderShape('diamond')))?.[1];
    const more = button();
    state.activeTool = { type: 'custom', customType: 'loop', locked: false, lastActiveTool: null };
    const loop = button();
    expect(loop).not.toBe(more);
    expect(markup(tools.renderShape('diamond'))).toContain('App-toolbar__extra-tools-trigger--selected');
    state.activeTool = { type: 'custom', customType: 'table', locked: false, lastActiveTool: null }; // in the row
    expect(button()).toBe(more);
  });

  it("MODES: shows a figure picked by its key on the menu's button, selected, when the mode gives it no button", () => {
    const { tools, state } = setup({ width: 1400 }); // System design (simple): no table
    const trigger = () => /<button[^>]*more-figures[^>]*>/.exec(markup(tools.renderShape('diamond')))?.[0] ?? '';
    expect(trigger()).not.toContain('--selected');
    expect(tools.onKeyDown(new KeyboardEvent('keydown', { key: 'T', shiftKey: true }))).toBe(true);
    expect(state.activeTool).toMatchObject({ type: 'custom', customType: 'table' });
    expect(trigger()).toContain('App-toolbar__extra-tools-trigger--selected');
    expect(trigger()).toContain('title="More figures: Table, Stream, Model, Neural net, Agent loop"');
    state.activeTool = { type: 'custom', customType: 'database', locked: false, lastActiveTool: null }; // a button
    expect(trigger()).not.toContain('--selected');
  });

  it("puts the database and the message in the diamond's and the ellipse's places in the phone layout, and the rest in a menu", () => {
    const phone = setup({ width: 600 }).tools;
    expect(phone.renderShape('rectangle')).toBeUndefined(); // Excalidraw's own, in its toolbar
    expect(ids(phone.renderShape('diamond'))).toEqual(['database']);
    expect(ids(phone.renderShape('ellipse'))).toEqual(['message', 'more-figures']);
    expect(ids(setup({ width: 400 }).tools.renderShape('ellipse'))).toEqual(['more-figures']);
    // One menu, in its place, for every other figure and the modes: no room for three at the toolbar's end.
    const menu = markup(phone.renderShape('ellipse'));
    expect(menu).toContain(
      'title="More figures: Table, Event, Queue, Topic, Stream, User, Phone, Browser, Model, Neural net, LLM, Agent, ' +
        'Agent loop. Mode: System design (simple)"',
    );
    expect(menu).not.toContain('excaliboard-more-figures--end');
    expect([phoneButtons(490), phoneButtons(489)]).toEqual([['message'], []]);
    // Excalidraw's phone layout: narrower than 730 px, or lower than 500 px and narrower than 1000.
    expect([isPhoneLayout(729, 800), isPhoneLayout(730, 800), isPhoneLayout(999, 499), isPhoneLayout(1000, 499)]).toEqual([
      true,
      false,
      true,
      false,
    ]);
  });

  it("MODES: starts in System design (simple): its figures after the rectangle, menus at the toolbar's end", () => {
    expect(DEFAULT_TOOLBAR_MODE).toBe('system-design-simple');
    const { tools } = setup({ width: 1400 });
    expect(tools.mode).toBe('system-design-simple');
    expect(tools.renderShape('rectangle')).toBeUndefined(); // Excalidraw's own, in its place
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
      'mode',
    ]);
    expect(tools.renderShape('ellipse')).toBeNull();
    const bar = markup(tools.renderShape('diamond'));
    expect(bar).not.toContain('excaliboard-figures-row');
    // The figures too specific for it have buttons in the full mode only; here, they are in the figures' menu, which
    // goes before Excalidraw's "More tools", and the mode's after it (styles.css).
    const left = FIGURE_GROUPS.flat().filter((kind) => !kindsOf('system-design-simple').includes(kind));
    expect(left).toEqual(['table', 'stream', 'model', 'network', 'loop']);
    expect(bar).toContain('class="excaliboard-more-figures excaliboard-more-figures--end"');
    expect(bar).toContain('title="More figures: Table, Stream, Model, Neural net, Agent loop"');
    expect(bar).toContain('class="excaliboard-more-figures excaliboard-mode"');
    expect(bar).toContain('title="Mode: System design (simple)"');
  });

  it('MODES: folds what the bar has no room for into the menu; an open sidebar takes room', () => {
    const menus = ['more-figures', 'mode'];
    const inBar = (width: number, extra: Record<string, unknown> = {}) =>
      ids(setup({ width, ...extra }).tools.renderShape('diamond')).filter((id) => !menus.includes(id)).length;
    expect([1400, 1280, 1279, 1000, 880, 879].map((width) => figuresInBar(width, 10))).toEqual([10, 10, 9, 3, 0, 0]);
    expect(inBar(1000)).toBe(3);
    // The figures' menu has the mode's figures the bar has no room for too, in their groups' order.
    expect(markup(setup({ width: 1000 }).tools.renderShape('diamond'))).toContain(
      'title="More figures: Table, Queue, Topic, Stream, User, Phone, Browser, Model, Neural net, LLM, Agent, ' +
        'Agent loop"',
    );
    expect(inBar(1100)).toBe(5);
    expect(inBar(1100, { openSidebar: { name: 'boards' } })).toBe(0);
    expect(roomOf({ width: 1400, openSidebar: { name: 'library' } })).toBe(1098);
    expect(roomOf({ width: 1400, openSidebar: null })).toBe(1400);
    // In the full mode's row too.
    const row = (extra: Record<string, unknown>) =>
      ids(setup({ width: 1400, mode: 'system-design', ...extra }).tools.renderShape('diamond')).length;
    expect(row({ openSidebar: { name: 'boards' } })).toBeLessThan(row({}));
  });

  it('MODES: switches the toolbar to the mode picked, which the host keeps', () => {
    const { tools } = setup({ width: 1400 });
    const changed: ToolbarMode[] = [];
    tools.onModeChange = (mode) => changed.push(mode);
    tools.changeMode('system-design');
    expect(changed).toEqual(['system-design']);
    expect(tools.mode).toBe('system-design');
    expect(markup(tools.renderShape('diamond'))).toContain('excaliboard-figures-row');
    expect(tools.renderShape('rectangle')).toBeNull(); // in the row now
    tools.changeMode('system-design');
    expect(changed).toEqual(['system-design']); // the mode in use: nothing to do
    expect(Object.keys(TOOLBAR_MODES)).toEqual(['system-design-simple', 'system-design']);
    expect([isToolbarMode('system-design'), isToolbarMode('ui-ux'), isToolbarMode(undefined)]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("MODES, TOOLBAR: picks in the menus, the mode in use checked, and gives the keys back to the editor", () => {
    const { tools, state, container, editor } = setup({ width: 1400 });
    editor.classList.add('excalidraw-container'); // Excalidraw's, which hears the keys
    editor.tabIndex = 0;
    const changed: ToolbarMode[] = [];
    tools.onModeChange = (mode) => changed.push(mode);
    const host = container.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const draw = () => act(() => root.render(<>{tools.renderShape('diamond')}</>));
    const click = (testid: string) => act(() => host.querySelector<HTMLElement>(`[data-testid="${testid}"]`)?.click());
    const texts = (selector: string) => [...host.querySelectorAll(selector)].map((el) => el.textContent);
    draw();
    // The figures without a button: a pick selects one, its menu closes, and the keys go to the editor.
    click('toolbar-more-figures');
    expect(texts('.excaliboard-more-figures--end .dropdown-menu-item__text')).toEqual([
      'Table',
      'Stream',
      'Model',
      'Neural net',
      'Agent loop',
    ]);
    click('toolbar-loop');
    expect(state.activeTool).toMatchObject({ type: 'custom', customType: 'loop' });
    expect(texts('.dropdown-menu-item__text')).toEqual([]);
    expect(document.activeElement).toBe(editor);
    // The modes, in a menu of their own.
    editor.blur();
    click('toolbar-mode');
    expect(
      [...host.querySelectorAll('[role="menuitemradio"]')].map((item) => [item.textContent, item.ariaChecked]),
    ).toEqual([
      ['System design (simple)', 'true'],
      ['System design (full)', 'false'],
    ]);
    click('toolbar-mode-system-design');
    expect(changed).toEqual(['system-design']);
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
