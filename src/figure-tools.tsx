/**
 * The toolbar's system-design figures (figures.ts): their buttons and keys, and how a figure is placed and named.
 *  - TOOLBAR: Excalidraw's toolbar asks for these buttons through a build patch (esbuild.config.mjs FIGURES): the
 *    database takes the diamond's place (3) and the message the ellipse's (4), followed by the queue, the event, the
 *    table, the user and the topic. In a tab too narrow for their buttons, the figures after the message share one
 *    menu, and in the narrowest the message joins them (buttonsAfterDatabase).
 *  - KEYS: the database and the message have the digits of the places they take, 3 and 4, and every figure has its
 *    first letter (SHORTCUTS), with Shift where the letter is one of Excalidraw's own keys: Q locks the tool, E is the
 *    eraser and T the text. The topic's T is the table's, so it has P, for pub/sub. The database has D, the key of the
 *    diamond, whose place it took; O still gives Excalidraw's ellipse, which has no button any more.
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

/** TOOLBAR: the database has the diamond's place; the ellipse's holds the others, as buttons or in one menu. */
const AFTER_DATABASE: readonly FigureKind[] = ['message', 'queue', 'event', 'table', 'user', 'topic'];

/** KEYS: each figure's letter (and digit), with Shift where Excalidraw has the letter. */
const SHORTCUTS: Record<FigureKind, { letter: string; shift?: true; digit?: string }> = {
  database: { letter: 'D', digit: '3' },
  message: { letter: 'M', digit: '4' },
  queue: { letter: 'Q', shift: true },
  event: { letter: 'E', shift: true },
  table: { letter: 'T', shift: true },
  user: { letter: 'U' },
  topic: { letter: 'P', shift: true },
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

/**
 * TOOLBAR: how many of the figures after the database have a button of their own in an editor `width` by `height` px;
 * the others share one menu. Excalidraw's desktop layout puts its menu, its toolbar and its library button in one row,
 * which fills about 760 px already: all six buttons need 200 px more, from 980 px, and the message's button and the
 * menu's need 40, from 800. Its phone layout, for an editor narrower than 730 px (or lower than 500 px and narrower
 * than 1000), gives the toolbar a row of its own, which holds all six from 670 px and the message and the menu from
 * 490. Below that, the menu alone takes the place of Excalidraw's ellipse, and the toolbar is as wide as its own.
 */
export function buttonsAfterDatabase(width: number, height: number): number {
  const phone = width < 730 || (height < 500 && width < 1000);
  const [all, message] = phone ? [670, 490] : [980, 800];
  return width >= all ? AFTER_DATABASE.length : width >= message ? 1 : 0;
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
  event: <path d="M13.1 3l-7.5 10.4h6.1l-1.1 7.6l7.8 -10.8h-6.1z" />,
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
};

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

/**
 * TOOLBAR: the figures a toolbar has no room for, in one menu drawn like Excalidraw's "More tools". Its button shows
 * the figure in use, or else the last one picked from it, and a click elsewhere or Escape closes the menu, as
 * Excalidraw's own do.
 */
function MoreFigures(props: {
  kinds: readonly FigureKind[];
  active: FigureKind | null;
  onSelect: (kind: FigureKind) => void;
}) {
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState<FigureKind | null>(null);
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
  const inUse = props.active !== null && kinds.includes(props.active) ? props.active : null;
  const shown = inUse ?? (last !== null && kinds.includes(last) ? last : (kinds[0] ?? 'queue'));
  const titles = kinds.map((kind) => FIGURES[kind].title).join(', ');
  return (
    <div className="excaliboard-more-figures" ref={ref}>
      <button
        type="button"
        className={classes(
          'dropdown-menu-button App-toolbar__extra-tools-trigger',
          !!inUse && 'App-toolbar__extra-tools-trigger--selected',
        )}
        title={`More figures: ${titles}`}
        aria-label="More figures"
        aria-expanded={open}
        data-testid="toolbar-more-figures"
        onClick={() => setOpen(!open)}
      >
        <FigureIcon kind={shown} />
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
                  setLast(kind);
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
          </div>
        </div>
      )}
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
    if (value !== 'diamond' && value !== 'ellipse') return undefined;
    const state = this.getApi()?.getAppState();
    const active = figureOf(state?.activeTool);
    const button = (kind: FigureKind) => (
      <FigureButton
        key={kind}
        kind={kind}
        group={this.group}
        checked={active === kind}
        onSelect={() => this.select(kind)}
      />
    );
    if (value === 'diamond') return <Fragment key={value}>{button('database')}</Fragment>;
    const buttons = state ? buttonsAfterDatabase(state.width, state.height) : AFTER_DATABASE.length;
    const inMenu = AFTER_DATABASE.slice(buttons);
    return (
      <Fragment key={value}>
        {AFTER_DATABASE.slice(0, buttons).map((kind) => button(kind))}
        {inMenu.length > 0 && (
          <MoreFigures key="more" kinds={inMenu} active={active} onSelect={(kind) => this.select(kind)} />
        )}
      </Fragment>
    );
  };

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
