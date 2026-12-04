/**
 * BOARDS (the web version only): the boards' place in Excalidraw's interface, drawn with Excalidraw's own components
 * and colours (web/boards.css), in the light and the dark theme alike.
 *  - PANEL: a sidebar named "boards" (Excalidraw's Sidebar, dockable like its library): New board and Import at the
 *    top, a search field from SEARCH_FROM boards, and the boards, most recently edited first, each with its picture,
 *    its name and when it was last edited; the open one is marked. A click opens a board (on the open one, it goes
 *    back to the drawing). A board's menu renames it, duplicates it, downloads it as a .excalidraw file or deletes
 *    it, which it asks about first, in the board's place in the list.
 *  - NAME: a new board, or a copy, has its name ready to type. Enter keeps it (Escape, the name it had) and, for a
 *    board just made and opened, goes back to the drawing. Leaving the field keeps what was typed.
 *  - PILL: in the desktop layout's bottom bar, the open board's name and whether it is saved; a click opens or closes
 *    the panel.
 *  - MENU: Excalidraw's main menu, with Boards, New board and Make a copy above its own items: the way to the boards
 *    in the phone layout, which has no bottom bar.
 */
import './boards.css';
import { Footer, MainMenu, Sidebar } from '@excalidraw/excalidraw';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { NAME_LIMIT, editedWhen, findBoards, type BoardInfo } from './boards';
import type { BoardsModel, BoardsState } from './boards-model';

export const BOARDS_SIDEBAR = 'boards';
/** PANEL: from how many boards the search field shows. */
export const SEARCH_FROM = 5;
/** PANEL: a board's menu's height, in pixels, about: it opens above its button when there is no room below. */
const MENU_HEIGHT = 150;
/** PANEL: where a board's menu shows, in the window: fixed, so that the list's scrolling doesn't cut it off. */
type MenuPlace = { top: number; right: number } | { bottom: number; right: number };

function menuPlace(button: DOMRect): MenuPlace {
  const right = Math.max(8, window.innerWidth - button.right);
  if (button.bottom + 4 + MENU_HEIGHT <= window.innerHeight - 8) return { top: button.bottom + 4, right };
  if (button.top - 4 - MENU_HEIGHT >= 8) return { bottom: window.innerHeight - button.top + 4, right };
  return { top: 8, right };
}

/** What the boards' interface asks the page to do. */
export interface BoardActions {
  open(id: string): void;
  create(): void;
  copyAndOpen(): void;
  duplicate(id: string): void;
  startRename(id: string): void;
  rename(id: string, name: string): void;
  cancelRename(): void;
  remove(id: string): void;
  download(id: string): void;
  importFiles(files: File[]): void;
  togglePanel(open?: boolean): void;
  /** NAME: closes the panel unless it is docked, and gives the keyboard back to the canvas. */
  backToDrawing(): void;
}

const classes = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(' ');

const icon = (paths: ReactNode) => (
  <svg
    aria-hidden="true"
    focusable="false"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {paths}
  </svg>
);

export const ICONS = {
  boards: icon(
    <>
      <rect x="3" y="7" width="14" height="13" rx="2" />
      <path d="M7 4h11a2 2 0 0 1 2 2v11" />
    </>,
  ),
  plus: icon(<path d="M12 5v14M5 12h14" />),
  open: icon(
    <>
      <path d="M14 3v4a1 1 0 0 0 1 1h4" />
      <path d="M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2z" />
      <path d="M12 17v-6M9 14l3 -3l3 3" />
    </>,
  ),
  more: icon(<path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3} />),
  rename: icon(
    <>
      <path d="M4 20h4l10.5 -10.5a2.83 2.83 0 0 0 -4 -4l-10.5 10.5v4" />
      <path d="M13.5 6.5l4 4" />
    </>,
  ),
  copy: icon(
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8v-2a2 2 0 0 0 -2 -2h-8a2 2 0 0 0 -2 2v8a2 2 0 0 0 2 2h2" />
    </>,
  ),
  download: icon(<path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2M7 11l5 5l5 -5M12 4v12" />),
  remove: icon(
    <path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3" />,
  ),
  search: icon(
    <>
      <circle cx="10" cy="10" r="6" />
      <path d="M21 21l-6.5 -6.5" />
    </>,
  ),
};

/**
 * NAME: whether a key goes to an IME composing text (a Japanese or Chinese name): isComposing, or the key code 229 that
 * Safari gives the Enter ending a composition, after its compositionend.
 */
const composing = (event: KeyboardEvent): boolean => event.isComposing || Reflect.get(event, 'keyCode') === 229;

/** The time now, again every half minute, for the boards' edit times. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/**
 * Closes something (a menu) on a pointer down outside `ref`, on Escape, which goes no further, and when the page
 * scrolls or resizes under it.
 */
function useDismiss(open: boolean, ref: RefObject<HTMLElement | null>, close: () => void): void {
  useEffect(() => {
    const doc = ref.current?.ownerDocument;
    const win = doc?.defaultView;
    if (!open || !doc || !win) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (!ref.current || !event.composedPath().includes(ref.current)) close();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      close();
    };
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('keydown', onKeyDown, true);
    doc.addEventListener('scroll', close, true);
    win.addEventListener('resize', close);
    return () => {
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('keydown', onKeyDown, true);
      doc.removeEventListener('scroll', close, true);
      win.removeEventListener('resize', close);
    };
  }, [open, ref, close]);
}

/** The boards' parts of Excalidraw's interface: the main menu, the pill and the panel. */
export function BoardsUI({ model, actions }: { model: BoardsModel; actions: BoardActions }) {
  const state = useSyncExternalStore(model.subscribe, model.snapshot);
  return (
    <>
      <BoardsMenu actions={actions} />
      <Footer>
        <BoardPill state={state} actions={actions} />
      </Footer>
      <Sidebar
        name={BOARDS_SIDEBAR}
        className="excaliboard-boards"
        docked={state.docked}
        onDock={(docked) => model.setDocked(docked)}
        onStateChange={(open) => model.setPanel(open?.name === BOARDS_SIDEBAR)}
      >
        <Sidebar.Header>
          <span className="excaliboard-boards__title">
            Boards
            <span className="excaliboard-boards__count" aria-label={`${state.boards.length} boards`}>
              {state.boards.length}
            </span>
          </span>
        </Sidebar.Header>
        <BoardsPanel state={state} actions={actions} />
      </Sidebar>
    </>
  );
}

/** MENU: the boards' items, then Excalidraw's own, as its default menu has them. */
function BoardsMenu({ actions }: { actions: BoardActions }) {
  return (
    <MainMenu>
      <MainMenu.Item icon={ICONS.boards} onSelect={() => actions.togglePanel(true)}>
        Boards
      </MainMenu.Item>
      <MainMenu.Item icon={ICONS.plus} onSelect={() => actions.create()}>
        New board
      </MainMenu.Item>
      <MainMenu.Item icon={ICONS.copy} onSelect={() => actions.copyAndOpen()}>
        Make a copy
      </MainMenu.Item>
      <MainMenu.Separator />
      <MainMenu.DefaultItems.LoadScene />
      <MainMenu.DefaultItems.SaveToActiveFile />
      <MainMenu.DefaultItems.Export />
      <MainMenu.DefaultItems.SaveAsImage />
      <MainMenu.DefaultItems.SearchMenu />
      <MainMenu.DefaultItems.Help />
      <MainMenu.DefaultItems.ClearCanvas />
      <MainMenu.Separator />
      <MainMenu.Group title="Excalidraw links">
        <MainMenu.DefaultItems.Socials />
      </MainMenu.Group>
      <MainMenu.Separator />
      <MainMenu.DefaultItems.ToggleTheme />
      <MainMenu.DefaultItems.ChangeCanvasBackground />
    </MainMenu>
  );
}

const STATUS: Record<BoardsState['status'], string> = { saved: 'Saved', saving: 'Saving…', failed: 'Not saved' };

/**
 * PILL: the open board's name and whether it is saved. It has Excalidraw's sidebar-trigger class, which its
 * sidebars' outside-click closing skips: a click on it closes the panel once, rather than closing and reopening it.
 */
export function BoardPill({ state, actions }: { state: BoardsState; actions: BoardActions }) {
  const board = state.boards.find(({ id }) => id === state.current);
  const status = state.lasting ? STATUS[state.status] : 'Not kept';
  return (
    <button
      type="button"
      className={classes(
        'sidebar-trigger excaliboard-board-pill',
        state.panelOpen && 'active',
        (state.status === 'failed' || !state.lasting) && 'is-failed',
      )}
      title={state.panelOpen ? 'Close the boards' : 'Your boards'}
      aria-expanded={state.panelOpen}
      onClick={() => actions.togglePanel()}
    >
      {ICONS.boards}
      <span className="excaliboard-board-pill__name">{board?.name ?? 'Boards'}</span>
      <span className="excaliboard-board-pill__status" role="status">
        {status}
      </span>
    </button>
  );
}

/** PANEL: the boards' actions and list. */
export function BoardsPanel({ state, actions }: { state: BoardsState; actions: BoardActions }) {
  const [query, setQuery] = useState('');
  const files = useRef<HTMLInputElement>(null);
  const now = useNow();
  const searching = state.boards.length >= SEARCH_FROM;
  const shown = searching ? findBoards(state.boards, query) : state.boards;
  return (
    <div className="excaliboard-boards__panel">
      <div className="excaliboard-boards__actions">
        <button type="button" className="excaliboard-boards__new" onClick={() => actions.create()}>
          {ICONS.plus}
          New board
        </button>
        <button
          type="button"
          className="excaliboard-boards__import"
          title="Import .excalidraw files as new boards"
          aria-label="Import .excalidraw files as new boards"
          onClick={() => files.current?.click()}
        >
          {ICONS.open}
        </button>
        <input
          ref={files}
          type="file"
          accept=".excalidraw,.json,application/json"
          multiple
          hidden
          onChange={(event) => {
            const chosen = [...(event.target.files ?? [])];
            event.target.value = '';
            if (chosen.length) actions.importFiles(chosen);
          }}
        />
      </div>
      {searching && (
        <label className="excaliboard-boards__search">
          {ICONS.search}
          <input
            type="search"
            placeholder="Search boards"
            aria-label="Search boards"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (composing(event.nativeEvent)) return event.stopPropagation(); // the IME's, not the sidebar's
              if (event.key !== 'Escape' || !query) return;
              event.stopPropagation(); // clears the search; the panel stays open
              setQuery('');
            }}
          />
        </label>
      )}
      <ul className="excaliboard-boards__list" aria-label="Boards">
        {shown.map((board) => (
          <BoardCard
            key={board.id}
            board={board}
            open={board.id === state.current}
            renaming={state.renaming?.id === board.id ? state.renaming : null}
            now={now}
            actions={actions}
          />
        ))}
        {!shown.length && <li className="excaliboard-boards__empty">No board's name has “{query.trim()}”.</li>}
      </ul>
      <p className="excaliboard-boards__note">
        {state.lasting
          ? 'Saved in this browser as you draw, and sent nowhere. Download a board to keep it elsewhere.'
          : "This browser keeps nothing (a private window?): these boards last until the page closes. Download the ones you need."}
      </p>
    </div>
  );
}

interface CardProps {
  board: BoardInfo;
  open: boolean;
  renaming: BoardsState['renaming'];
  now: number;
  actions: BoardActions;
}

function BoardCard({ board, open, renaming, now, actions }: CardProps) {
  const [menu, setMenu] = useState<MenuPlace | null>(null);
  const [confirming, setConfirming] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useDismiss(menu !== null, menuRef, () => setMenu(null));
  const choose = (action: () => void) => () => {
    setMenu(null);
    action();
  };
  const picture = board.thumbnail ? (
    <img className="excaliboard-board__picture" src={board.thumbnail} alt="" draggable={false} />
  ) : (
    <span className="excaliboard-board__picture is-empty">{ICONS.boards}</span>
  );
  const when = <span className="excaliboard-board__when">{editedWhen(board.updated, now)}</span>;

  if (confirming)
    return (
      <li
        className="excaliboard-board is-confirming"
        role="alertdialog"
        aria-label={`Delete ${board.name}?`}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || composing(event.nativeEvent)) return;
          event.stopPropagation(); // ends the question; the panel stays open
          setConfirming(false);
        }}
      >
        <p className="excaliboard-board__question">
          Delete “<span className="excaliboard-board__question-name">{board.name}</span>”? It can't be undone.
        </p>
        <div className="excaliboard-board__answers">
          <button type="button" className="excaliboard-board__answer is-danger" onClick={() => actions.remove(board.id)}>
            Delete
          </button>
          <button type="button" className="excaliboard-board__answer" autoFocus onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      </li>
    );

  return (
    <li className={classes('excaliboard-board', open && 'is-open', menu && 'has-menu')} data-board={board.id}>
      {renaming ? (
        <div className="excaliboard-board__main">
          {picture}
          <span className="excaliboard-board__text">
            <NameField board={board} fresh={renaming.fresh} actions={actions} />
            {when}
          </span>
        </div>
      ) : (
        <button
          type="button"
          className="excaliboard-board__main"
          aria-current={open ? 'true' : undefined}
          title={open ? `${board.name} (open)` : `Open ${board.name}`}
          onClick={() => actions.open(board.id)}
        >
          {picture}
          <span className="excaliboard-board__text">
            <span className="excaliboard-board__name">{board.name}</span>
            {when}
          </span>
        </button>
      )}
      <div className="excaliboard-board__menu-anchor" ref={menuRef}>
        <button
          type="button"
          className="excaliboard-board__more"
          aria-label={`More for ${board.name}`}
          title="More"
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          onClick={(event) => setMenu(menu ? null : menuPlace(event.currentTarget.getBoundingClientRect()))}
        >
          {ICONS.more}
        </button>
        {menu && (
          <div className="excaliboard-board__menu" role="menu" style={menu}>
            <button type="button" role="menuitem" onClick={choose(() => actions.startRename(board.id))}>
              {ICONS.rename}Rename
            </button>
            <button type="button" role="menuitem" onClick={choose(() => actions.duplicate(board.id))}>
              {ICONS.copy}Duplicate
            </button>
            <button type="button" role="menuitem" onClick={choose(() => actions.download(board.id))}>
              {ICONS.download}Download
            </button>
            <button type="button" role="menuitem" className="is-danger" onClick={choose(() => setConfirming(true))}>
              {ICONS.remove}Delete…
            </button>
          </div>
        )}
      </div>
    </li>
  );
}

/** NAME: a board's name, ready to type. */
function NameField({ board, fresh, actions }: { board: BoardInfo; fresh: boolean; actions: BoardActions }) {
  const typed = useRef(board.name);
  const done = useRef(false);
  const finish = (keep: boolean, back: boolean): void => {
    if (done.current) return;
    done.current = true;
    if (keep) actions.rename(board.id, typed.current);
    else actions.cancelRename();
    if (back && fresh) actions.backToDrawing();
  };
  // A field taken away while focused (the panel closing at a click outside it) gets no blur: what was typed stays.
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => () => finishRef.current(true, false), []);
  return (
    <input
      className="excaliboard-board__name-field"
      aria-label="Board name"
      defaultValue={board.name}
      maxLength={NAME_LIMIT}
      autoFocus
      spellCheck={false}
      onFocus={(event) => event.target.select()}
      onChange={(event) => {
        typed.current = event.target.value;
      }}
      onKeyDown={(event) => {
        // An IME's Enter or Escape picks or drops a candidate of the name being composed: it ends nothing here, and
        // reaches no listener of Excalidraw's (its sidebar closes at an Escape, taking the field with it).
        if (composing(event.nativeEvent)) return event.stopPropagation();
        if (event.key === 'Enter') finish(true, true);
        else if (event.key === 'Escape') {
          event.stopPropagation(); // only the typing ends here; NAME decides whether the panel closes
          finish(false, true);
        }
      }}
      onBlur={() => finish(true, false)}
    />
  );
}
