// More than one mode (src/modes.ts), as UI/UX will make: the toolbar's button that switches them, the menu's figures by
// mode, the phone layout's menu, the room the bar keeps for the button, and the settings' dropdown. The modes here are
// System design and, standing in for the ones to come, an AI mode made of figures that exist.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FigureTools, figuresInBar, menuOf } from '../src/figure-tools';
import type { FigureKind } from '../src/figures';
import { TOOLBAR_MODE_IDS, TOOLBAR_MODES, type ToolbarMode } from '../src/modes';
import { SettingsTab } from '../src/settings';
import { App } from './obsidian-mock';

vi.mock('../src/modes', async (importOriginal) => {
  const modes = await importOriginal<typeof import('../src/modes')>();
  const TOOLBAR_MODES = {
    ...modes.TOOLBAR_MODES,
    ai: { title: 'AI', figures: ['llm', 'agent', 'loop', 'model', 'network', 'user'], bar: ['llm', 'agent', 'loop'] },
  };
  return {
    ...modes,
    TOOLBAR_MODES,
    TOOLBAR_MODE_IDS: Object.keys(TOOLBAR_MODES),
    isToolbarMode: (value: unknown) => typeof value === 'string' && Object.hasOwn(TOOLBAR_MODES, value),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AI = 'ai' as ToolbarMode;

/** The toolbar's figures in an editor `width` px wide and 800 high, in `mode`. */
function setup(width: number, mode: ToolbarMode = 'system-design') {
  const state: { width: number; height: number; openSidebar: null; activeTool: unknown } = {
    width,
    height: 800,
    openSidebar: null,
    activeTool: { type: 'selection', customType: null, locked: false, lastActiveTool: null },
  };
  const api = {
    getAppState: () => state,
    setActiveTool: (tool: { type: string; customType?: string }) => {
      state.activeTool = { type: tool.type, customType: tool.customType ?? null, locked: false, lastActiveTool: null };
    },
    setCursor: vi.fn(),
  };
  const container = document.body.appendChild(document.createElement('div'));
  const editor = container.appendChild(document.createElement('div'));
  editor.className = 'excalidraw excalidraw-container'; // Excalidraw's, which hears the keys
  editor.tabIndex = 0;
  const tools = new FigureTools(container, () => api as never);
  tools.mode = mode;
  return { tools, container, editor };
}

const markup = (node: unknown) => renderToStaticMarkup(<>{node}</>);
const ids = (node: unknown) => [...markup(node).matchAll(/data-testid="toolbar-([^"]+)"/g)].map(([, id]) => id);

afterEach(() => {
  document.body.replaceChildren();
});

describe('MODES, more than one', () => {
  it('ends the toolbar with a button that switches them, after Excalidraw\'s "More tools", with room kept for it', () => {
    expect(TOOLBAR_MODE_IDS).toEqual(['system-design', 'ai']);
    const { tools } = setup(1400);
    const bar = markup(tools.renderShape('diamond'));
    expect(ids(tools.renderShape('diamond'))).toEqual([...TOOLBAR_MODES['system-design'].bar, 'more-figures', 'mode']);
    expect(bar).toContain('class="excaliboard-more-figures excaliboard-mode"'); // put last by styles.css
    expect(bar).toContain('title="Mode: System design"');
    // A button more: one figure less in the bar, from 1279 px rather than 1239.
    expect([1400, 1280, 1279, 1240].map((width) => figuresInBar(width, 10))).toEqual([10, 10, 9, 9]);
  });

  it("shows a mode's main figures, and lists its others first in the menu, then the other modes', titled", () => {
    const { tools } = setup(1400, AI);
    expect(ids(tools.renderShape('diamond'))).toEqual(['llm', 'agent', 'loop', 'more-figures', 'mode']);
    expect(menuOf(AI, ['llm', 'agent', 'loop'])).toEqual([
      { title: 'AI', kinds: ['model', 'network', 'user'] },
      {
        title: 'System design',
        kinds: ['database', 'table', 'message', 'event', 'queue', 'topic', 'stream', 'phone', 'browser'],
      },
    ]);
    // In System design, the AI mode has no figure left to list: one list, untitled.
    const bar: readonly FigureKind[] = TOOLBAR_MODES['system-design'].bar;
    expect(menuOf('system-design', bar)).toEqual([{ title: null, kinds: ['table', 'stream', 'model', 'network', 'loop'] }]);
  });

  it('switches the mode in its own menu, the one in use checked, and gives the keys back to the editor', () => {
    const { tools, container, editor } = setup(1400);
    const changed: ToolbarMode[] = [];
    tools.onModeChange = (mode) => changed.push(mode);
    const host = container.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const draw = () => act(() => root.render(<>{tools.renderShape('diamond')}</>));
    const click = (testid: string) => act(() => host.querySelector<HTMLElement>(`[data-testid="${testid}"]`)?.click());
    const texts = (selector: string) => [...host.querySelectorAll(selector)].map((el) => el.textContent);
    draw();
    click('toolbar-mode');
    expect([...host.querySelectorAll('[role="menuitemradio"]')].map((item) => [item.textContent, item.ariaChecked])).toEqual(
      [
        ['System design', 'true'],
        ['AI', 'false'],
      ],
    );
    click('toolbar-mode-ai');
    expect(changed).toEqual(['ai']);
    expect(tools.mode).toBe('ai');
    expect(texts('[role="menuitemradio"]')).toEqual([]); // the menu closed
    expect(document.activeElement).toBe(editor);
    // Drawn again, as the editor does: the AI mode's figures, and its menu, its own figures first.
    draw();
    expect([...host.querySelectorAll('[data-testid^="toolbar-"]')].map((el) => el.getAttribute('data-testid'))).toEqual([
      'toolbar-llm',
      'toolbar-agent',
      'toolbar-loop',
      'toolbar-more-figures',
      'toolbar-mode',
    ]);
    click('toolbar-more-figures');
    expect(texts('.dropdown-menu-group-title')).toEqual(['AI', 'System design']);
    expect(texts('.dropdown-menu-item__text').slice(0, 4)).toEqual(['Model', 'Neural net', 'User', 'Database']);
    act(() => root.unmount());
  });

  it("puts the modes in the phone layout's one menu, after the figures, its first figures in their places", () => {
    const { tools } = setup(600, AI);
    expect(ids(tools.renderShape('diamond'))).toEqual(['llm']);
    expect(ids(tools.renderShape('ellipse'))).toEqual(['agent', 'more-figures']);
    expect(markup(tools.renderShape('ellipse'))).toContain(
      'title="More figures: Agent loop, Model, Neural net, User, Database, Table, Message, Event, Queue, Topic, ' +
        'Stream, Phone, Browser. Mode: AI"',
    );
  });

  it('offers them in the settings, as a dropdown that switches them', async () => {
    const plugin = {
      app: new App(),
      settings: { folder: '', toolbarMode: 'system-design' },
      setFolder: vi.fn(),
      setToolbarMode: vi.fn(),
    };
    const tab = new SettingsTab(plugin as never);
    expect(tab.getSettingDefinitions().map((item) => ('control' in item ? item.control.key : null))).toEqual([
      'folder',
      'toolbarMode',
    ]);
    expect(tab.getSettingDefinitions()[1]).toMatchObject({
      name: 'Toolbar',
      control: { type: 'dropdown', options: { 'system-design': 'System design', ai: 'AI' } },
    });
    expect(tab.getControlValue('toolbarMode')).toBe('system-design');
    await tab.setControlValue('toolbarMode', 'ai');
    expect(plugin.setToolbarMode).toHaveBeenCalledWith('ai');
    await tab.setControlValue('toolbarMode', 'not a mode');
    expect(plugin.setToolbarMode).toHaveBeenCalledTimes(1);
  });
});
