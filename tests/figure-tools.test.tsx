// The toolbar's figures (src/figure-tools.tsx) with a stand-in for Excalidraw's imperative API: their buttons in the
// places of the diamond and the ellipse, keys 3 and 4, placing a figure with a click or a drag, and its name.
import { CaptureUpdateAction, setCustomTextMetricsProvider } from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { AppState, PointerDownState } from '@excalidraw/excalidraw/types';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FigureTools, buttonsAfterDatabase, figureForKey, keysOf } from '../src/figure-tools';
import { FIGURE_KINDS } from '../src/figures';

// jsdom has no canvas to measure text with: here a character is half as wide as its font is tall.
setCustomTextMetricsProvider({ getLineWidth: (text, font) => text.length * Number.parseFloat(font) * 0.5 });

type Tool = AppState['activeTool'];
type State = Record<string, unknown> & {
  activeTool: Tool;
  selectedElementIds: Record<string, true>;
  selectedGroupIds: Record<string, boolean>;
  editingGroupId: string | null;
};

/** Excalidraw as figure-tools.tsx sees it: its state, its scene and the calls that change them. */
function setup(overrides: Record<string, unknown> = {}) {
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
    ...overrides,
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

  it("puts the database in the diamond's place and the message in the ellipse's, with their digits in the corner", () => {
    const { tools } = setup();
    const diamond = markup(tools.renderShape('diamond'));
    expect(diamond).toContain('data-testid="toolbar-database"');
    expect(diamond).toContain('title="Database — D or 3"');
    expect(diamond).toContain('aria-keyshortcuts="D 3"');
    expect(diamond).toContain('<span class="ToolIcon__keybinding">3</span>');
    const ellipse = markup(tools.renderShape('ellipse'));
    expect(ellipse).toContain('title="Message — M or 4"');
    expect(ellipse).toContain('title="Queue — Shift+Q"');
    expect(ellipse).toContain('<span class="ToolIcon__keybinding">U</span>');
    const labels = [...ellipse.matchAll(/class="ToolIcon__keybinding">([^<]*)</g)].map(([, label]) => label);
    expect(labels).toEqual(['4', 'U']); // a key with Shift is in the tooltip only
    for (const shape of ['selection', 'rectangle', 'arrow', 'line', 'freedraw', 'text', 'image', 'eraser'])
      expect(tools.renderShape(shape), shape).toBeUndefined(); // Excalidraw draws its own
  });

  it('follows the message with the queue, the event, the table, the user and the topic, when it has room for them', () => {
    const { tools } = setup({ width: 1200 });
    const ellipse = markup(tools.renderShape('ellipse'));
    const testIds = [...ellipse.matchAll(/data-testid="([^"]+)"/g)].map(([, id]) => id);
    expect(testIds).toEqual(FIGURE_KINDS.slice(1).map((kind) => `toolbar-${kind}`));
  });

  it('puts them in one menu, drawn like Excalidraw\'s "More tools", when the toolbar has no room for them', () => {
    const ids = (width: number) => [
      ...markup(setup({ width }).tools.renderShape('ellipse')).matchAll(/data-testid="toolbar-([^"]+)"/g),
    ];
    expect(ids(900).map(([, id]) => id)).toEqual(['message', 'more-figures']);
    expect(ids(760).map(([, id]) => id)).toEqual(['more-figures']); // the message too: Excalidraw's own width
    expect(markup(setup({ width: 900 }).tools.renderShape('ellipse'))).toContain('App-toolbar__extra-tools-trigger');
  });

  it("gives the figures after the database the buttons Excalidraw's desktop and phone layouts have room for", () => {
    const at = (width: number, height = 800) => buttonsAfterDatabase(width, height);
    // The desktop layout: Excalidraw's menu, its toolbar and its library button share one row.
    expect([at(1200), at(980), at(979), at(800), at(799), at(730)]).toEqual([6, 6, 1, 1, 0, 0]);
    // The phone layout, narrower than 730 px or lower than 500: the toolbar has a row of its own.
    expect([at(729), at(670), at(669), at(490), at(489), at(360)]).toEqual([6, 6, 1, 1, 0, 0]);
    expect(at(900, 480)).toBe(6);
  });

  it("gives each editor's buttons a radio group of their own, so that two open drawings don't untick each other", () => {
    const group = (node: unknown) => /name="([^"]+)"/.exec(markup(node))?.[1];
    const [first, second] = [setup().tools, setup().tools];
    expect(group(first.renderShape('diamond'))).toBe(group(first.renderShape('ellipse')));
    expect(group(first.renderShape('diamond'))).not.toBe(group(second.renderShape('diamond')));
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

  it('leaves Excalidraw its own keys: Q, E, T, P and O alone, Shift with D, M or U, and keys with Cmd, Ctrl or Alt', () => {
    const { tools, api } = setup();
    for (const init of [
      { key: 'q' }, // locks the tool
      { key: 'e' }, // the eraser
      { key: 't' }, // the text
      { key: 'p' }, // the pencil
      { key: 'o' }, // the ellipse, which has no button
      { key: '5' },
      { key: 'D', shiftKey: true },
      { key: '#', shiftKey: true }, // Shift+3 on a US keyboard: Excalidraw's zoom to the selection
      { key: '3', metaKey: true },
      { key: 'd', ctrlKey: true },
      { key: 'm', altKey: true },
    ])
      expect(tools.onKeyDown(new KeyboardEvent('keydown', init)), JSON.stringify(init)).toBe(false);
    expect(api.setActiveTool).not.toHaveBeenCalled();
  });

  it("gives every figure its own keys, written as Excalidraw writes a tool's", () => {
    expect(FIGURE_KINDS.map(keysOf)).toEqual(['D or 3', 'M or 4', 'Shift+Q', 'Shift+E', 'Shift+T', 'U', 'Shift+P']);
    for (const key of ['3', '4', 'd', 'm', 'u'])
      expect(
        FIGURE_KINDS.filter((kind) => figureForKey(key, false) === kind),
        key,
      ).toHaveLength(1);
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
