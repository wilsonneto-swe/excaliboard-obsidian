// The boards panel and the bottom bar's pill (web/boards-ui.tsx), rendered in jsdom with stand-in actions: what they
// show, and what each click, key and name typed asks the page to do.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardInfo } from '../web/boards';
import type { BoardsState } from '../web/boards-model';
import { BoardPill, BoardsPanel, SEARCH_FROM, type BoardActions } from '../web/boards-ui';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.now();
const board = (name: string, minutesAgo = 0, thumbnail: string | null = null): BoardInfo => ({
  id: `id-${name}`,
  name,
  created: 0,
  updated: NOW - minutesAgo * 60_000,
  thumbnail,
  revision: 'r',
});
const state = (changes: Partial<BoardsState> = {}): BoardsState => ({
  boards: [board('Plan', 0, 'data:image/png;base64,PLAN'), board('Payments', 5)],
  current: 'id-Plan',
  status: 'saved',
  lasting: true,
  renaming: null,
  panelOpen: true,
  docked: false,
  toolbarMode: 'system-design-simple',
  ...changes,
});
const actions = (): { [K in keyof BoardActions]: ReturnType<typeof vi.fn> } => ({
  open: vi.fn(),
  create: vi.fn(),
  copyAndOpen: vi.fn(),
  duplicate: vi.fn(),
  startRename: vi.fn(),
  rename: vi.fn(),
  cancelRename: vi.fn(),
  remove: vi.fn(),
  download: vi.fn(),
  importFiles: vi.fn(),
  togglePanel: vi.fn(),
  backToDrawing: vi.fn(),
});

let container: HTMLElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function panel(boards: BoardsState = state()) {
  const called = actions();
  act(() => root.render(<BoardsPanel state={boards} actions={called as unknown as BoardActions} />));
  return called;
}
const $ = <T extends Element = HTMLElement>(selector: string) => container.querySelector<T & Element>(selector);
const $$ = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)];
const card = (name: string) => $(`[data-board="id-${name}"]`);
const press = (target: Element, key: string) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
const click = (target: Element | null) =>
  act(() => {
    (target as HTMLElement).click();
  });
const type = (input: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const menuItem = (name: string, label: string) => {
  click(card(name)?.querySelector('.excaliboard-board__more') ?? null);
  return $$('[role="menuitem"]').find((item) => item.textContent?.startsWith(label)) ?? null;
};

describe('PANEL', () => {
  it('lists the boards as given, with their pictures and edit times, the open one marked', () => {
    panel();
    expect($$('.excaliboard-board__name').map((el) => el.textContent)).toEqual(['Plan', 'Payments']);
    expect($$('.excaliboard-board__when').map((el) => el.textContent)).toEqual([
      'Edited just now',
      'Edited 5 min ago',
    ]);
    expect(card('Plan')?.classList).toContain('is-open');
    expect(card('Plan')?.querySelector('[aria-current="true"]')).not.toBeNull();
    expect(card('Payments')?.querySelector('[aria-current]')).toBeNull();
    expect(card('Plan')?.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,PLAN');
    expect(card('Payments')?.querySelector('.excaliboard-board__picture.is-empty')).not.toBeNull();
  });

  it('opens a board with a click', () => {
    const called = panel();
    click(card('Payments')?.querySelector('.excaliboard-board__main') ?? null);
    expect(called.open).toHaveBeenCalledWith('id-Payments');
  });

  it('adds a board, and imports the files chosen', () => {
    const called = panel();
    click($('.excaliboard-boards__new'));
    expect(called.create).toHaveBeenCalledOnce();
    const input = $<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error('no file input');
    expect(input.multiple).toBe(true);
    const file = new File(['{}'], 'Plan.excalidraw');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(called.importFiles).toHaveBeenCalledWith([file]);
  });

  it(`searches the boards from ${SEARCH_FROM} of them; Escape clears the search and stays in the panel`, () => {
    panel();
    expect($('input[type="search"]')).toBeNull();
    const names = ['Payments', 'Checkout', 'Pay later', 'Search', 'Orders'];
    panel(state({ boards: names.map((name) => board(name)), current: 'id-Orders' }));
    const search = $<HTMLInputElement>('input[type="search"]');
    if (!search) throw new Error('no search');
    type(search, 'PAY');
    expect($$('.excaliboard-board__name').map((el) => el.textContent)).toEqual(['Payments', 'Pay later']);
    type(search, 'nothing');
    expect($('.excaliboard-boards__empty')?.textContent).toBe('No board\'s name has “nothing”.');
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    act(() => {
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true }));
    });
    expect(search.value).toBe('nothing'); // an IME's Escape: neither the search nor the panel ends
    press(search, 'Escape');
    document.removeEventListener('keydown', outside);
    expect(search.value).toBe('');
    expect(outside).not.toHaveBeenCalled();
    expect($$('.excaliboard-board__name')).toHaveLength(names.length);
  });

  it("says where the boards are kept, and when this browser doesn't keep them", () => {
    panel();
    expect($('.excaliboard-boards__note')?.textContent).toContain('Saved in this browser');
    panel(state({ lasting: false }));
    expect($('.excaliboard-boards__note')?.textContent).toContain('last until the page closes');
  });
});

describe("PANEL: a board's menu", () => {
  it('renames, duplicates and downloads the board', () => {
    const called = panel();
    click(menuItem('Payments', 'Rename'));
    expect(called.startRename).toHaveBeenCalledWith('id-Payments');
    expect($('[role="menu"]')).toBeNull();
    click(menuItem('Payments', 'Duplicate'));
    expect(called.duplicate).toHaveBeenCalledWith('id-Payments');
    click(menuItem('Plan', 'Download'));
    expect(called.download).toHaveBeenCalledWith('id-Plan');
  });

  it('closes at Escape or a click outside it, and only it', () => {
    panel();
    const more = card('Plan')?.querySelector('.excaliboard-board__more') ?? null;
    click(more);
    expect(more?.getAttribute('aria-expanded')).toBe('true');
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    press(document.body, 'Escape');
    document.removeEventListener('keydown', outside);
    expect($('[role="menu"]')).toBeNull();
    expect(outside).not.toHaveBeenCalled();
    click(more);
    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect($('[role="menu"]')).toBeNull();
  });

  it('opens above its button near the bottom of the window, below it elsewhere, and closes when the list scrolls', () => {
    panel();
    const more = card('Payments')?.querySelector<HTMLElement>('.excaliboard-board__more');
    if (!more) throw new Error('no menu button');
    const at = (top: number) => () => ({ top, bottom: top + 32, left: 260, right: 292, width: 32, height: 32, x: 260, y: top }) as DOMRect;
    more.getBoundingClientRect = at(100);
    click(more);
    expect($('[role="menu"]')?.getAttribute('style')).toBe(`top: 136px; right: ${window.innerWidth - 292}px;`);
    act(() => {
      container.querySelector('.excaliboard-boards__list')?.dispatchEvent(new Event('scroll'));
    });
    expect($('[role="menu"]')).toBeNull();
    more.getBoundingClientRect = at(window.innerHeight - 40);
    click(more);
    expect($('[role="menu"]')?.getAttribute('style')).toBe(`bottom: 44px; right: ${window.innerWidth - 292}px;`);
  });

  it('asks before deleting, in the board’s place', () => {
    const called = panel();
    click(menuItem('Payments', 'Delete'));
    expect(called.remove).not.toHaveBeenCalled();
    expect(card('Payments')).toBeNull(); // the question takes its place
    const question = $('[role="alertdialog"]');
    expect(question?.textContent).toContain('Delete “Payments”?');
    expect(document.activeElement?.textContent).toBe('Cancel'); // Enter alone deletes nothing
    click([...(question?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Cancel') ?? null);
    expect(card('Payments')).not.toBeNull();

    click(menuItem('Payments', 'Delete'));
    click($('[role="alertdialog"] .is-danger'));
    expect(called.remove).toHaveBeenCalledWith('id-Payments');
  });
});

describe('NAME: typing a board’s name', () => {
  const field = () => {
    const input = $<HTMLInputElement>('.excaliboard-board__name-field');
    if (!input) throw new Error('no name field');
    return input;
  };

  it('starts with the name selected; Enter keeps what was typed', () => {
    const called = panel(state({ renaming: { id: 'id-Payments', fresh: false } }));
    const input = field();
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 'Payments'.length]);
    type(input, 'Payments v2');
    press(input, 'Enter');
    expect(called.rename).toHaveBeenCalledWith('id-Payments', 'Payments v2');
    expect(called.backToDrawing).not.toHaveBeenCalled(); // a board renamed from the panel: the panel stays
  });

  it("leaves an IME's Enter and Escape to the name being composed, and to no listener of Excalidraw's", () => {
    const called = panel(state({ renaming: { id: 'id-Plan', fresh: true } }));
    const outside = vi.fn();
    document.addEventListener('keydown', outside); // where Excalidraw's sidebar closes at an Escape
    for (const key of ['Enter', 'Escape'])
      act(() => {
        field().dispatchEvent(new KeyboardEvent('keydown', { key, isComposing: true, bubbles: true, cancelable: true }));
      });
    document.removeEventListener('keydown', outside);
    expect(outside).not.toHaveBeenCalled();
    act(() => {
      field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true }));
    });
    expect(called.rename).not.toHaveBeenCalled();
    expect(called.cancelRename).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field());
    press(field(), 'Enter');
    expect(called.rename).toHaveBeenCalledOnce();
  });

  it('goes back to the drawing after naming a board just made', () => {
    const called = panel(state({ renaming: { id: 'id-Plan', fresh: true } }));
    type(field(), 'Checkout');
    press(field(), 'Enter');
    expect(called.rename).toHaveBeenCalledWith('id-Plan', 'Checkout');
    expect(called.backToDrawing).toHaveBeenCalledOnce();
  });

  it('Escape keeps the name it had, and goes no further', () => {
    const called = panel(state({ renaming: { id: 'id-Plan', fresh: true } }));
    type(field(), 'Not this');
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    press(field(), 'Escape');
    document.removeEventListener('keydown', outside);
    expect(called.cancelRename).toHaveBeenCalledOnce();
    expect(called.rename).not.toHaveBeenCalled();
    expect(called.backToDrawing).toHaveBeenCalledOnce();
    expect(outside).not.toHaveBeenCalled();
  });

  it('keeps what was typed when the field is left, or taken away while focused', () => {
    let called = panel(state({ renaming: { id: 'id-Plan', fresh: false } }));
    type(field(), 'Left');
    act(() => field().blur());
    expect(called.rename).toHaveBeenCalledWith('id-Plan', 'Left');
    expect(called.rename).toHaveBeenCalledOnce();

    called = panel(state({ renaming: { id: 'id-Payments', fresh: false } }));
    type(field(), 'Taken away');
    act(() => root.unmount()); // the panel closing at a click outside it
    root = createRoot(container);
    expect(called.rename).toHaveBeenCalledWith('id-Payments', 'Taken away');
  });
});

describe('PILL', () => {
  function pill(boards: BoardsState) {
    const called = actions();
    act(() => root.render(<BoardPill state={boards} actions={called as unknown as BoardActions} />));
    const button = $('button');
    if (!button) throw new Error('no pill');
    return { called, button };
  }

  it("shows the open board's name and whether it is saved, and opens or closes the panel", () => {
    const { called, button } = pill(state({ panelOpen: false }));
    expect($('.excaliboard-board-pill__name')?.textContent).toBe('Plan');
    expect($('.excaliboard-board-pill__status')?.textContent).toBe('Saved');
    expect(button.classList).toContain('sidebar-trigger'); // Excalidraw's outside click leaves it to its own click
    expect(button.getAttribute('aria-expanded')).toBe('false');
    click(button);
    expect(called.togglePanel).toHaveBeenCalledWith();
    expect(pill(state({ panelOpen: true })).button.classList).toContain('active');
  });

  it('says when a change is being saved, refused, or not kept at all', () => {
    pill(state({ status: 'saving' }));
    expect($('.excaliboard-board-pill__status')?.textContent).toBe('Saving…');
    const failed = pill(state({ status: 'failed' }));
    expect($('.excaliboard-board-pill__status')?.textContent).toBe('Not saved');
    expect(failed.button.classList).toContain('is-failed');
    pill(state({ lasting: false }));
    expect($('.excaliboard-board-pill__status')?.textContent).toBe('Not kept');
  });
});
