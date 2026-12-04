/**
 * The toolbar's system-design figures (figures.ts): their buttons and keys, and how a figure is placed and named.
 *  - TOOLBAR: Excalidraw's toolbar asks for these buttons through a build patch (esbuild.config.mjs FIGURES), in the
 *    places of its diamond and its ellipse, which it no longer shows. What it shows depends on the mode (modes.ts),
 *    which the menu after the figures switches, and the host keeps for the user (onModeChange):
 *    - System design (simple), the default: the mode's figures in the toolbar, after Excalidraw's rectangle, as many
 *      as fit (figuresInBar).
 *    - System design (full): in the desktop layout, every figure in a row of its own under Excalidraw's tools, in
 *      groups (FIGURE_GROUPS): data, messages, clients and AI. Excalidraw's rectangle moves to the row too, first, as
 *      the box of a service: the toolbar keeps the tools that aren't shapes, and the row starts with the keys 2, 3
 *      and 4. The row stays clear of the panel Excalidraw opens on its left (figuresInRow).
 *    In the phone layout, whose toolbar is a row of its own already, either mode puts the database in the diamond's
 *    place and the message in the ellipse's, and the mode's other figures in the menu; in the narrowest, the message
 *    joins them. The figures a toolbar has no room for are in the menu too, and an open sidebar takes room (roomOf).
 *  - KEYS: the database and the message have the digits of the places they took in the toolbar, 3 and 4, and every
 *    figure has a letter (SHORTCUTS), with Shift where the letter is taken: by one of Excalidraw's own keys (Q locks
 *    the tool, E is the eraser, T the text, P the pencil, L the line, A the arrow, O the ellipse, I the eyedropper, K
 *    the laser) or by another figure. The topic has P, for pub/sub; the stream K, for Kafka; the phone M, for mobile;
 *    the model I, for AI; and the agent loop O, for its shape. The database has D, the key of the diamond, whose place
 *    it took; O alone still gives Excalidraw's ellipse, which has no button any more. Every figure's key works in
 *    every mode, its button shown or not: a figure in use without a button of its own shows on the menu's button,
 *    selected, until it is placed.
 *  - TOOL: each figure is one of Excalidraw's custom tools. As with its own shapes, Excalidraw switches back to the
 *    selection tool after one figure (unless the tool is locked), and undo takes the figure away in one step.
 *  - PLACE: a click puts the figure at its size, centred on the pointer; a drag sizes it from where it started. Shift
 *    keeps its proportions, and Cmd/Ctrl stops snapping to the grid, as for Excalidraw's shapes.
 *  - NAME: a figure just placed has its placeholder name open for typing, selected. When the typing ends with Escape,
 *    the whole figure is selected, as a new rectangle is: Excalidraw would select only the part that holds the name,
 *    and a drag would pull that part out of its figure. A locked tool places figures without opening their names.
 */
import { CaptureUpdateAction, FONT_FAMILY, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw';
import type { AppState, ExcalidrawImperativeAPI, PointerDownState } from '@excalidraw/excalidraw/types';
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { TOOLBAR_MODES, TOOLBAR_MODE_IDS, DEFAULT_TOOLBAR_MODE, type ToolbarMode } from './modes';
import {
  FIGURES,
  FIGURE_KINDS,
  FigureSeeds,
  boxAt,
  boxBetween,
  buildFigure,
  isFigureKind,
  type Box,
  type Figure,
  type FigureKind,
  type FigureStyle,
} from './figures';

/** TOOLBAR: the figures in their groups, in the order of the desktop layout's row: data, messages, clients and AI. */
export const FIGURE_GROUPS: readonly (readonly FigureKind[])[] = [
  ['database', 'table'],
  ['message', 'event', 'queue', 'topic', 'stream'],
  ['user', 'phone', 'browser'],
  ['model', 'network', 'llm', 'agent', 'loop'],
];
const IN_ORDER: readonly FigureKind[] = FIGURE_GROUPS.flat();

/** MODES: the figures a mode shows, in its order. */
export const kindsOf = (mode: ToolbarMode): readonly FigureKind[] => {
  const { kinds } = TOOLBAR_MODES[mode];
  return kinds === 'all' ? IN_ORDER : kinds;
};

/** KEYS: each figure's letter (and digit), with Shift where the letter is taken. */
const SHORTCUTS: Record<FigureKind, { letter: string; shift?: true; digit?: string }> = {
  database: { letter: 'D', digit: '3' },
  message: { letter: 'M', digit: '4' },
  queue: { letter: 'Q', shift: true },
  event: { letter: 'E', shift: true },
  table: { letter: 'T', shift: true },
  user: { letter: 'U' },
  topic: { letter: 'P', shift: true },
  stream: { letter: 'K', shift: true },
  phone: { letter: 'M', shift: true },
  browser: { letter: 'B' },
  model: { letter: 'I', shift: true },
  network: { letter: 'N' },
  llm: { letter: 'L', shift: true },
  agent: { letter: 'A', shift: true },
  loop: { letter: 'O', shift: true },
};

/**
 * KEYS: the figure a key selects, or null. A digit counts with or without Shift (some keyboards, such as French
 * ones, type digits with Shift); a letter counts in either case, as Caps Lock may have changed it.
 */
export function figureForKey(key: string, shiftKey: boolean): FigureKind | null {
  return (
    FIGURE_KINDS.find((kind) => {
      const { letter, shift = false, digit } = SHORTCUTS[kind];
      return key === digit || (key.toUpperCase() === letter && shiftKey === shift);
    }) ?? null
  );
}

/** KEYS: a figure's keys as Excalidraw writes a tool's in its tooltip: "D or 3", "Shift+Q". */
export function keysOf(kind: FigureKind): string {
  const { letter, shift, digit } = SHORTCUTS[kind];
  const key = shift ? `Shift+${letter}` : letter;
  return digit ? `${key} or ${digit}` : key;
}

/** TOOLBAR: Excalidraw's phone layout, for an editor narrower than 730 px, or lower than 500 px and narrower than 1000. */
export const isPhoneLayout = (width: number, height: number): boolean =>
  width < 730 || (height < 500 && width < 1000);

/**
 * TOOLBAR: sizes, in px. A button takes 40 (36 and the gap), a divider between groups 13 (1, its margins and the gap)
 * and the menu's button 40. The row is centred under the toolbar, and keeps 234 px clear on either side, for the
 * panel Excalidraw opens on the left of a selection (202 px from 16), and its padding. Excalidraw's menu, toolbar
 * (without the figures) and library button fill about 800 px of the desktop layout's top row. An open sidebar takes
 * 302 px.
 */
const ROW = { button: 40, divider: 13, menu: 40, side: 234, padding: 8, bar: 800, sidebar: 302 };

/**
 * TOOLBAR: the width the desktop layout's toolbar and row have room in: the editor's, without an open sidebar's.
 * (Excalidraw doesn't say whether a sidebar is docked; open and not docked, it covers that room all the same.)
 */
export const roomOf = (state: Pick<AppState, 'width' | 'openSidebar'>): number =>
  state.width - (state.openSidebar ? ROW.sidebar : 0);

/**
 * TOOLBAR: how many of a mode's figures the desktop layout's toolbar holds after the rectangle (System design,
 * simple), in `width` px of room; the others are in the menu after them.
 */
export function figuresInBar(width: number, count: number): number {
  return Math.max(0, Math.min(count, Math.floor((width - ROW.bar - ROW.menu) / ROW.button)));
}

/**
 * TOOLBAR: how many figures, in the order of FIGURE_GROUPS, the desktop layout's row holds in an editor `width` px
 * wide, after the rectangle; the others share the menu at its end. All of them from about 1120 px.
 */
export function figuresInRow(width: number): number {
  const room = width - 2 * ROW.side - ROW.padding - ROW.button;
  const starts = new Set(FIGURE_GROUPS.slice(1).map((group) => group[0]));
  let used = 0;
  for (const [i, kind] of IN_ORDER.entries()) {
    used += ROW.button + (starts.has(kind) ? ROW.divider : 0);
    const menu = i + 1 < IN_ORDER.length ? ROW.menu : 0;
    if (used + menu > room) return i;
  }
  return IN_ORDER.length;
}

/**
 * TOOLBAR: the phone layout's figures after the database's button: the message's button from 490 px, and the menu
 * that holds the others. Its toolbar has a row of its own, which Excalidraw's own tools fill below 490.
 */
export function phoneButtons(width: number): FigureKind[] {
  return width >= 490 ? ['message'] : [];
}

/** The buttons' icons, drawn like Excalidraw's own (24 units, 1.5 strokes). */
const ICONS: Record<FigureKind, ReactNode> = {
  database: (
    <>
      <ellipse cx="12" cy="6" rx="7" ry="3" />
      <path d="M5 6v12c0 1.66 3.13 3 7 3s7 -1.34 7 -3v-12" />
    </>
  ),
  message: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="1" />
      <path d="M3 6l9 6l9 -6" />
    </>
  ),
  queue: (
    <>
      <rect x="3" y="8" width="18" height="8" rx="1" />
      <path d="M7.5 8v8M12 8v8M16.5 8v8" />
    </>
  ),
  event: (
    <>
      <path d="M12 16.5h-8a1 1 0 0 1 -1 -1v-10a1 1 0 0 1 1 -1h13a1 1 0 0 1 1 1v5.5" />
      <path d="M3 5l7.5 5.5l7.5 -5.5" />
      <circle cx="17.5" cy="16.5" r="4.5" />
      <path d="M18 13.8l-2.1 3h1.9l-.5 2.4l2.2 -3.1h-1.9z" />
    </>
  ),
  table: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="1" />
      <path d="M4 9h16M7 13h7M7 16.5h5" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="5" r="2.5" />
      <path d="M12 7.5v6.5M7 10h10M7.5 21l4.5 -7l4.5 7" />
    </>
  ),
  topic: (
    <>
      <ellipse cx="18" cy="12" rx="3" ry="7" />
      <path d="M18 5h-12c-1.66 0 -3 3.13 -3 7s1.34 7 3 7h12" />
    </>
  ),
  stream: (
    <>
      <ellipse cx="18" cy="12" rx="3" ry="7" />
      <path d="M18 5h-12c-1.66 0 -3 3.13 -3 7s1.34 7 3 7h12" />
      <path d="M5 9.7h10M5 14.3h10" />
    </>
  ),
  phone: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2" />
      <path d="M11 5.5h2M11 18.5h2" />
    </>
  ),
  browser: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 8.5h18M6 6.25h.01M8.5 6.25h.01M11 6.25h.01" />
    </>
  ),
  model: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="M11 7.5l1.1 3.4l3.4 1.1l-3.4 1.1l-1.1 3.4l-1.1 -3.4l-3.4 -1.1l3.4 -1.1z" />
      <path d="M16.5 5.5l.4 1.1l1.1 .4l-1.1 .4l-.4 1.1l-.4 -1.1l-1.1 -.4l1.1 -.4z" />
    </>
  ),
  network: (
    <>
      <path d="M5 7l7 -2M5 7l7 7M5 17l7 -12M5 17l7 -3M12 5l7 4M12 14l7 -5M12 5l7 10M12 14l7 1M12 19l7 -10M12 19l7 -4M5 7l7 12M5 17l7 2" />
      <circle cx="5" cy="7" r="1.4" fill="currentColor" />
      <circle cx="5" cy="17" r="1.4" fill="currentColor" />
      <circle cx="12" cy="5" r="1.4" fill="currentColor" />
      <circle cx="12" cy="14" r="1.4" fill="currentColor" />
      <circle cx="12" cy="19" r="1.4" fill="currentColor" />
      <circle cx="19" cy="9" r="1.4" fill="currentColor" />
      <circle cx="19" cy="15" r="1.4" fill="currentColor" />
    </>
  ),
  llm: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="1.5" />
      <path d="M9 3v3M12 3v3M15 3v3M9 18v3M12 18v3M15 18v3M3 9h3M3 12h3M3 15h3M18 9h3M18 12h3M18 15h3" />
    </>
  ),
  agent: (
    <>
      <rect x="5" y="8" width="14" height="11" rx="2" />
      <path d="M12 8v-3M9.5 12.5h.01M14.5 12.5h.01M10 16h4M3 11.5v4M21 11.5v4" />
      <circle cx="12" cy="4" r="1" />
    </>
  ),
  loop: (
    <>
      <path d="M17.6 7.2a7.5 7.5 0 1 1 -4.4 -3.1" />
      <path d="M13.6 1.9l-.6 2.3l2.3 .5" />
      <path d="M12 8.5l.9 2.6l2.6 .9l-2.6 .9l-.9 2.6l-.9 -2.6l-2.6 -.9l2.6 -.9z" />
    </>
  ),
};

/** TOOLBAR: Excalidraw's rectangle, drawn as its own button draws it. */
const RECTANGLE_ICON = (
  <svg
    aria-hidden="true"
    focusable="false"
    role="img"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.5}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="4" y="4" width="16" height="16" rx="2" />
  </svg>
);

/** The class attribute of the names that apply. */
const classes = (...names: (string | false | null)[]): string => names.filter(Boolean).join(' ');

/** A figure's icon, drawn like Excalidraw's own. */
function FigureIcon({ kind }: { kind: FigureKind }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      role="img"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <g strokeWidth={1.5}>{ICONS[kind]}</g>
    </svg>
  );
}

/**
 * TOOLBAR: a figure's button, built like Excalidraw's own tool buttons so its stylesheet draws it the same, with its
 * digit in the corner, or else its letter, as Excalidraw's own show theirs. A key with Shift is in the tooltip only:
 * the corner holds one character, and the letter alone is Excalidraw's.
 */
function FigureButton(props: { kind: FigureKind; group: string; checked: boolean; onSelect: () => void }) {
  const { title } = FIGURES[props.kind];
  const { letter, shift, digit } = SHORTCUTS[props.kind];
  return (
    <label className="ToolIcon Shape fillable" title={`${title} — ${keysOf(props.kind)}`}>
      <input
        className="ToolIcon_type_radio ToolIcon_size_medium"
        type="radio"
        name={props.group}
        aria-label={title}
        aria-keyshortcuts={[shift ? `Shift+${letter}` : letter, digit].filter(Boolean).join(' ')}
        data-testid={`toolbar-${props.kind}`}
        checked={props.checked}
        onChange={props.onSelect}
      />
      <div className="ToolIcon__icon">
        <FigureIcon kind={props.kind} />
        {(digit ?? !shift) && <span className="ToolIcon__keybinding">{digit ?? letter}</span>}
      </div>
    </label>
  );
}

/** TOOLBAR: the menu's button when no figure of the menu is in use: shapes, one being added. */
const MORE_FIGURES_ICON = (
  <svg
    aria-hidden="true"
    focusable="false"
    role="img"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.5}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M4 4h6v6h-6zM14 4h6v6h-6zM4 14h6v6h-6zM14 17h6M17 14v6" />
  </svg>
);

/** TOOLBAR: Excalidraw's rectangle tool, first in the desktop layout's row, with its key in the corner as Excalidraw's. */
function RectangleButton(props: { group: string; checked: boolean; onSelect: () => void }) {
  return (
    <label className="ToolIcon Shape fillable" title="Rectangle — R or 2">
      <input
        className="ToolIcon_type_radio ToolIcon_size_medium"
        type="radio"
        name={props.group}
        aria-label="Rectangle"
        aria-keyshortcuts="R 2"
        data-testid="toolbar-rectangle"
        checked={props.checked}
        onChange={props.onSelect}
      />
      <div className="ToolIcon__icon">
        {RECTANGLE_ICON}
        <span className="ToolIcon__keybinding">2</span>
      </div>
    </label>
  );
}

/**
 * TOOLBAR: the figures a toolbar has no room for, in one menu drawn like Excalidraw's "More tools", and the modes.
 * Its button shows the figure in use when no button of its own shows it (one in the menu, or one the mode leaves out,
 * picked by its key), selected, as Excalidraw shows its own; or else that it holds more. A click elsewhere or Escape
 * closes the menu, as Excalidraw's own do.
 */
function MoreFigures(props: {
  kinds: readonly FigureKind[];
  active: FigureKind | null;
  onSelect: (kind: FigureKind) => void;
  mode: ToolbarMode;
  onMode: (mode: ToolbarMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const doc = ref.current?.ownerDocument;
    if (!open || !doc) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (!ref.current || !event.composedPath().includes(ref.current)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      setOpen(false);
    };
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('keydown', onKeyDown, true);
    return () => {
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);
  const { kinds } = props;
  const inUse = props.active;
  const titles = kinds.map((kind) => FIGURES[kind].title).join(', ');
  const mode = TOOLBAR_MODES[props.mode].title;
  return (
    <div className="excaliboard-more-figures" ref={ref}>
      <button
        type="button"
        className={classes(
          'dropdown-menu-button App-toolbar__extra-tools-trigger',
          !!inUse && 'App-toolbar__extra-tools-trigger--selected',
        )}
        title={kinds.length ? `More figures: ${titles}. Mode: ${mode}` : `Mode: ${mode}`}
        aria-label={kinds.length ? 'More figures, and the mode' : 'The mode'}
        aria-expanded={open}
        data-testid="toolbar-more-figures"
        onClick={() => setOpen(!open)}
      >
        {inUse ? <FigureIcon kind={inUse} /> : MORE_FIGURES_ICON}
      </button>
      {open && (
        <div className="dropdown-menu excaliboard-more-figures__menu">
          <div className="Island dropdown-menu-container" style={{ '--padding': 2, zIndex: 2 } as CSSProperties}>
            {kinds.map((kind) => (
              <button
                key={kind}
                type="button"
                className={classes(
                  'dropdown-menu-item dropdown-menu-item-base',
                  kind === inUse && 'dropdown-menu-item--selected',
                )}
                title={FIGURES[kind].title}
                data-testid={`toolbar-${kind}`}
                onClick={() => {
                  setOpen(false);
                  props.onSelect(kind);
                }}
              >
                <div className="dropdown-menu-item__icon">
                  <FigureIcon kind={kind} />
                </div>
                <div className="dropdown-menu-item__text">{FIGURES[kind].title}</div>
                <div className="dropdown-menu-item__shortcut">{keysOf(kind)}</div>
              </button>
            ))}
            {kinds.length > 0 && <div className="excaliboard-more-figures__separator" />}
            <div className="dropdown-menu-group-title">Mode</div>
            {TOOLBAR_MODE_IDS.map((id) => (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={id === props.mode}
                className={classes(
                  'dropdown-menu-item dropdown-menu-item-base',
                  id === props.mode && 'dropdown-menu-item--selected',
                )}
                data-testid={`toolbar-mode-${id}`}
                onClick={() => {
                  setOpen(false);
                  props.onMode(id);
                }}
              >
                <div className="dropdown-menu-item__icon">{id === props.mode && CHECK_ICON}</div>
                <div className="dropdown-menu-item__text">{TOOLBAR_MODES[id].title}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** MODES: the mark of the mode in use, in the menu. */
const CHECK_ICON = (
  <svg
    aria-hidden="true"
    focusable="false"
    role="img"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M5 12l5 5l10 -10" />
  </svg>
);

/**
 * TOOLBAR: the desktop layout's row of figures: an island like the toolbar's, under it, where Excalidraw's hint is
 * (styles.css moves the hint below it).
 */
function FigureRow(props: { children: ReactNode }) {
  return (
    <div className="Island excaliboard-figures-row" style={{ '--padding': 1 } as CSSProperties}>
      <div className="Stack Stack_horizontal" style={{ '--gap': 1 } as CSSProperties}>
        {props.children}
      </div>
    </div>
  );
}

/** The figure tool that is active, if one is. */
const figureOf = (tool: AppState['activeTool'] | undefined): FigureKind | null =>
  tool?.type === 'custom' && isFigureKind(tool.customType) ? tool.customType : null;

/** The editor's current style, which a new figure takes, as a new rectangle does. */
const styleOf = (state: AppState): FigureStyle => ({
  strokeColor: state.currentItemStrokeColor,
  backgroundColor: state.currentItemBackgroundColor,
  fillStyle: state.currentItemFillStyle,
  strokeWidth: state.currentItemStrokeWidth,
  strokeStyle: state.currentItemStrokeStyle,
  roughness: state.currentItemRoughness,
  opacity: state.currentItemOpacity,
  fontFamily: state.currentItemFontFamily,
  fontSize: state.currentItemFontSize,
  roundness: state.currentItemRoundness,
});

/** The grid that new figures snap to, if it is on and Cmd/Ctrl isn't held. */
const gridOf = (state: AppState, free: boolean): number | null =>
  state.gridModeEnabled && !free && state.gridSize > 0 ? state.gridSize : null;
const snap = (point: { x: number; y: number }, grid: number | null) =>
  grid ? { x: Math.round(point.x / grid) * grid, y: Math.round(point.y / grid) * grid } : point;

/** PLACE: how far, in screen pixels, the pointer moves before a click becomes a drag. */
const DRAG_THRESHOLD = 4;

interface Placing {
  kind: FigureKind;
  /** Where the pointer went down, in scene coordinates. */
  origin: { x: number; y: number };
  style: FigureStyle;
  seeds: FigureSeeds;
  figure: Figure | null;
  dragged: boolean;
  /** Cmd/Ctrl was held as the pointer went down: a click places the figure off the grid, as Excalidraw does. */
  free: boolean;
}

/** How many editors have figure tools, to name each one's radio group. */
let editors = 0;

export class FigureTools {
  /**
   * TOOLBAR: the radio group of this editor's buttons. A page holds every open drawing's editor, and one group for all
   * of them would untick a figure in one drawing when another drawing's figure is picked.
   */
  private readonly group = `excaliboard-figures-${++editors}`;
  /** MODES: what the toolbar shows; the editor sets it, and draws the toolbar again, when the host changes it. */
  mode: ToolbarMode = DEFAULT_TOOLBAR_MODE;
  /** MODES: the editor's: it draws the toolbar again and tells the host, which keeps the mode for the user. */
  onModeChange: ((mode: ToolbarMode) => void) | null = null;
  private placing: Placing | null = null;
  /** NAME: the figure whose name is open, or about to be; `editing` once Excalidraw opened it. */
  private naming: { figure: Figure; editing: boolean } | null = null;
  private pendingMove: PointerEvent | null = null;
  private frame = 0;
  private timer = 0;

  constructor(
    private readonly container: HTMLElement,
    private readonly getApi: () => ExcalidrawImperativeAPI | null,
  ) {}

  /**
   * TOOLBAR: what Excalidraw's toolbar shows in the place of its shape `value`: the figures' buttons, or undefined to
   * show its own. Called while Excalidraw draws its toolbar, so its state is the one being drawn.
   */
  readonly renderShape = (value: string): ReactNode | undefined => {
    if (value !== 'diamond' && value !== 'ellipse' && value !== 'rectangle') return undefined;
    const state = this.getApi()?.getAppState();
    const active = figureOf(state?.activeTool);
    const [width, height] = state ? [state.width, state.height] : [Infinity, Infinity];
    const room = state ? roomOf(state) : Infinity;
    const phone = isPhoneLayout(width, height);
    const kinds = kindsOf(this.mode);
    const row = TOOLBAR_MODES[this.mode].row && !phone;
    // The rectangle moves to the row of the full mode; elsewhere it stays Excalidraw's.
    if (value === 'rectangle') return row ? null : undefined;
    const button = (kind: FigureKind) => (
      <FigureButton
        key={kind}
        kind={kind}
        group={this.group}
        checked={active === kind}
        onSelect={() => this.select(kind)}
      />
    );
    // The figure in use, for the menu's button, when no button of its own shows it.
    const menu = (rest: readonly FigureKind[], buttons: readonly FigureKind[]) => (
      <MoreFigures
        key="more"
        kinds={rest}
        active={active !== null && !buttons.includes(active) ? active : null}
        onSelect={(kind) => this.select(kind)}
        mode={this.mode}
        onMode={(mode) => this.changeMode(mode)}
      />
    );
    if (row) {
      // The figures' row, under the toolbar, in the diamond's place; the ellipse's stays empty.
      if (value === 'ellipse') return null;
      const shown = kinds.slice(0, figuresInRow(room));
      return (
        <FigureRow key={value}>
          <RectangleButton
            group={this.group}
            checked={state?.activeTool.type === 'rectangle'}
            onSelect={() => this.getApi()?.setActiveTool({ type: 'rectangle' })}
          />
          {FIGURE_GROUPS.map((group, g) => {
            const inGroup = group.filter((kind) => shown.includes(kind));
            return (
              inGroup.length > 0 && (
                <Fragment key={group[0]}>
                  {g > 0 && <div className="App-toolbar__divider" />}
                  {inGroup.map((kind) => button(kind))}
                </Fragment>
              )
            );
          })}
          {menu(kinds.slice(shown.length), shown)}
        </FigureRow>
      );
    }
    if (phone) {
      if (value === 'diamond') return <Fragment key={value}>{kinds.includes('database') && button('database')}</Fragment>;
      const inline = phoneButtons(width).filter((kind) => kinds.includes(kind));
      return (
        <Fragment key={value}>
          {inline.map((kind) => button(kind))}
          {menu(
            kinds.filter((kind) => kind !== 'database' && !inline.includes(kind)),
            kinds.includes('database') ? ['database', ...inline] : inline,
          )}
        </Fragment>
      );
    }
    // The desktop layout's one bar: the mode's figures after the rectangle, as many as fit, then the menu.
    if (value === 'ellipse') return null;
    const inline = kinds.slice(0, figuresInBar(room, kinds.length));
    return (
      <Fragment key={value}>
        {inline.map((kind) => button(kind))}
        {menu(kinds.slice(inline.length), inline)}
      </Fragment>
    );
  };

  /** MODES: switches the toolbar to `mode`, which the host keeps for the user and draws (onModeChange). */
  changeMode(mode: ToolbarMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.onModeChange?.(mode);
  }

  select(kind: FigureKind): void {
    const api = this.getApi();
    if (!api) return;
    api.setActiveTool({ type: 'custom', customType: kind });
    // Excalidraw leaves the cursor of a custom tool to its host. setCursor is typed loosely in 0.18.1.
    (api.setCursor as (cursor: string) => void)('crosshair');
    // Excalidraw loads only the fonts a drawing uses, and a name is measured when its figure is placed: load the
    // current font now, as a new drawing may have none. (Typing the name measures it again.)
    const { currentItemFontFamily, currentItemFontSize } = api.getAppState();
    const family = Object.entries(FONT_FAMILY).find(([, id]) => id === currentItemFontFamily)?.[0];
    if (family)
      this.container.ownerDocument.fonts?.load(`${currentItemFontSize}px "${family}"`, 'Database').catch(() => {});
  }

  /**
   * KEYS: a figure's key on the canvas, in the capture phase, before Excalidraw takes 3, 4 or D for its diamond and
   * ellipse; true when the key was taken. The caller leaves out keys typed in a text field.
   */
  onKeyDown(event: KeyboardEvent): boolean {
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    const kind = figureForKey(event.key, event.shiftKey);
    const api = this.getApi();
    if (!kind || !api) return false;
    const state = api.getAppState();
    // As Excalidraw's own tool keys: not in view mode, nor while drawing, typing, dragging or in a dialog.
    if (
      state.viewModeEnabled ||
      state.newElement ||
      state.selectionElement ||
      state.selectedElementsAreBeingDragged ||
      state.editingTextElement ||
      state.openDialog
    )
      return false;
    event.preventDefault();
    event.stopPropagation();
    this.select(kind);
    return true;
  }

  /** PLACE: Excalidraw's onPointerDown. */
  readonly onPointerDown = (activeTool: AppState['activeTool'], pointerDownState: PointerDownState): void => {
    const kind = figureOf(activeTool);
    const api = this.getApi();
    if (!kind || !api) return;
    this.stopPlacing();
    this.naming = null;
    const { x, y } = pointerDownState.origin;
    this.placing = {
      kind,
      origin: { x, y },
      free: pointerDownState.withCmdOrCtrl,
      style: styleOf(api.getAppState()),
      seeds: new FigureSeeds(),
      figure: null,
      dragged: false,
    };
    window.addEventListener('pointermove', this.onPointerMove);
  };

  /** PLACE: a drag sizes the figure, once a frame. */
  private readonly onPointerMove = (event: PointerEvent): void => {
    this.pendingMove = event;
    if (!this.frame) this.frame = window.requestAnimationFrame(() => this.applyMove());
  };

  private applyMove(): void {
    this.frame = 0;
    const event = this.pendingMove;
    this.pendingMove = null;
    const { placing } = this;
    const api = this.getApi();
    if (!event || !placing || !api) return;
    const state = api.getAppState();
    const point = viewportCoordsToSceneCoords(event, state);
    const { origin } = placing;
    if (!placing.dragged && Math.hypot(point.x - origin.x, point.y - origin.y) * state.zoom.value < DRAG_THRESHOLD)
      return;
    placing.dragged = true;
    const grid = gridOf(state, event.ctrlKey || event.metaKey);
    this.place(placing, boxBetween(placing.kind, snap(origin, grid), snap(point, grid), event.shiftKey));
  }

  /** PLACE: Excalidraw's onPointerUp, before it switches back to the selection tool and records the undo step. */
  readonly onPointerUp = (activeTool: AppState['activeTool']): void => {
    const { placing, pendingMove } = this;
    if (!placing) return;
    if (pendingMove) this.applyMove(); // the last move, not yet drawn
    this.stopPlacing();
    const api = this.getApi();
    if (!api) return;
    if (!placing.dragged) {
      const { x, y } = placing.origin;
      this.place(placing, boxAt(placing.kind, x, y, gridOf(api.getAppState(), placing.free)));
    }
    if (placing.figure && !activeTool.locked) this.openName(placing.figure);
  };

  /** PLACE: puts the figure in `box`, in place of its last box; Excalidraw records it when the pointer goes up. */
  private place(placing: Placing, box: Box): void {
    const api = this.getApi();
    if (!api) return;
    const previous = new Set(placing.figure?.elements.map((el) => el.id));
    placing.figure = buildFigure(placing.kind, box, placing.style, placing.seeds);
    const others = api.getSceneElementsIncludingDeleted().filter((el) => !previous.has(el.id));
    api.updateScene({
      elements: [...others, ...placing.figure.elements],
      captureUpdate: CaptureUpdateAction.EVENTUALLY,
    });
  }

  private stopPlacing(): void {
    window.removeEventListener('pointermove', this.onPointerMove);
    if (this.frame) window.cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.pendingMove = null;
    this.placing = null;
  }

  /**
   * NAME: once Excalidraw is done with the pointer, selects what holds the figure's name inside its group and presses
   * Enter, Excalidraw's own key for typing a selected shape's label or a selected text.
   */
  private openName(figure: Figure): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      const api = this.getApi();
      const editor = this.container.querySelector('.excalidraw');
      if (!api || !editor || !api.getSceneElements().some((el) => el.id === figure.nameTarget)) return;
      flushSync(() =>
        api.updateScene({
          appState: {
            selectedElementIds: { [figure.nameTarget]: true },
            selectedGroupIds: {},
            editingGroupId: figure.groupId,
          },
        }),
      );
      this.naming = { figure, editing: false };
      editor.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }),
      );
    });
  }

  /** NAME: Excalidraw's onChange; when the name's typing ends with Escape, selects the whole figure. */
  onChange(state: AppState): void {
    const { naming } = this;
    if (!naming) return;
    const { figure } = naming;
    const selected = Object.keys(state.selectedElementIds);
    if (state.editingTextElement) {
      if (state.editingTextElement.id === figure.nameId) naming.editing = true;
      else this.naming = null;
      return;
    }
    const onlyTarget = selected.length === 1 && selected[0] === figure.nameTarget;
    if (!naming.editing) {
      if (!onlyTarget) this.naming = null; // the name never opened, and the selection moved on
      return;
    }
    this.naming = null;
    // Escape selects what held the name; a click elsewhere selects what it hit, which stays selected.
    if (!onlyTarget) return;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      const api = this.getApi();
      const ids = api?.getSceneElements().flatMap((el) => (el.groupIds.includes(figure.groupId) ? [el.id] : []));
      if (!api || !ids?.length) return;
      api.updateScene({
        appState: {
          selectedElementIds: Object.fromEntries(ids.map((id) => [id, true as const])),
          selectedGroupIds: { [figure.groupId]: true },
          editingGroupId: null,
        },
      });
    });
  }

  dispose(): void {
    this.stopPlacing();
    window.clearTimeout(this.timer);
    this.naming = null;
  }
}
