/**
 * The system-design figures the toolbar offers next to Excalidraw's own shapes (figure-tools.tsx): a database, a
 * message, a queue, an event, a table, a user and a topic. This module builds a figure's elements from a box and the
 * editor's current style; it never touches the page or the scene.
 *  - PLAIN: a figure is Excalidraw's own elements (rectangles, an ellipse, lines and text) in one group, so a drawing
 *    that holds figures stays a plain Excalidraw file: excalidraw.com opens it and draws it the same, and editor.tsx
 *    CHECK accepts it.
 *  - BODY: every figure has a rectangle that arrows bind to: its outline where the figure is a box (the envelope, the
 *    queue, the table) and otherwise an invisible one (no stroke, no fill, opacity 0), which a new colour, fill or
 *    stroke for the whole figure leaves invisible. Lines can't take arrows or a label in Excalidraw, so a user drawn
 *    with lines alone would let arrows go. A database's body is the part under its lid, which is an ellipse: arrows
 *    from above bind to the lid, and the name is centred under it. A topic is a database on its side: its body is
 *    the part left of its end.
 *  - NAME: a database's or a topic's name is the label of its body, a table's the label of its header (its columns are
 *    the label of the box below). The other figures have their name under them, a centred text that grows downwards. A
 *    new figure is named after its kind ("Database"), which figure-tools.tsx selects for typing over.
 *  - FIT: Excalidraw grows a box whose label doesn't fit it, which would leave the label outside the rest of a figure
 *    (a small database, a large font). The size Excalidraw gave such a box is what it needs: the figure's own layout
 *    is then grown until that box is as large (a database's lid grows with it, so its body gets only part of each
 *    pixel), and the figure is built again at that size.
 *  - STYLE: a new figure takes the editor's current stroke, fill, sloppiness, opacity and font, as a new rectangle does.
 *  - STABLE: a figure being dragged to size is built again for each box with the same seeds, so its hand-drawn
 *    strokes don't change while it grows. Its elements get new ids each time: Excalidraw remembers the height a box
 *    grew to when its label didn't fit, by the box's id, and would shrink the body back to it once the name is typed.
 */
import { ROUNDNESS, convertToExcalidrawElements } from '@excalidraw/excalidraw';
import type { ExcalidrawElementSkeleton } from '@excalidraw/excalidraw/data/transform';
import type {
  ExcalidrawElement,
  FillStyle,
  FontFamilyValues,
  StrokeRoundness,
  StrokeStyle,
} from '@excalidraw/excalidraw/element/types';

/** The figures, in the toolbar's order. */
export const FIGURE_KINDS = ['database', 'message', 'queue', 'event', 'table', 'user', 'topic'] as const;
export type FigureKind = (typeof FIGURE_KINDS)[number];
export const isFigureKind = (value: unknown): value is FigureKind => FIGURE_KINDS.includes(value as FigureKind);

/** STYLE: the editor's current style (appState.currentItem...), which a new figure takes. */
export interface FigureStyle {
  strokeColor: string;
  backgroundColor: string;
  fillStyle: FillStyle;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  roughness: number;
  opacity: number;
  fontFamily: FontFamilyValues;
  fontSize: number;
  roundness: StrokeRoundness;
}

/** A box on the canvas, in scene coordinates. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FigureSpec {
  /** The tool's name, in its button's tooltip, and a new figure's name. */
  title: string;
  /** The size a click places: the whole of a database, a table or a topic, the drawing above the others' names. */
  width: number;
  height: number;
  /** The smallest a drag makes it. */
  minWidth: number;
  minHeight: number;
}

export const FIGURES: Record<FigureKind, FigureSpec> = {
  database: { title: 'Database', width: 120, height: 140, minWidth: 40, minHeight: 40 },
  message: { title: 'Message', width: 80, height: 60, minWidth: 30, minHeight: 20 },
  queue: { title: 'Queue', width: 160, height: 60, minWidth: 60, minHeight: 20 },
  event: { title: 'Event', width: 40, height: 60, minWidth: 20, minHeight: 30 },
  table: { title: 'Table', width: 200, height: 120, minWidth: 80, minHeight: 80 },
  user: { title: 'User', width: 40, height: 80, minWidth: 20, minHeight: 40 },
  topic: { title: 'Topic', width: 200, height: 60, minWidth: 60, minHeight: 30 },
};

/** NAME: the columns a new table lists. */
export const TABLE_COLUMNS = 'id\nname';

/** Excalidraw's ids: 21 letters, digits, _ and -. */
const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';

/** STABLE: the seeds of one figure's elements by their role in it, the same each time it is built. */
export class FigureSeeds {
  private readonly seeds = new Map<string, number>();
  constructor(private readonly random: () => number = Math.random) {}

  /** A new element id. */
  newId(): string {
    return Array.from({ length: 21 }, () => ID_CHARS[Math.floor(this.random() * ID_CHARS.length)]).join('');
  }

  seed(role: string): number {
    let seed = this.seeds.get(role);
    if (seed === undefined) {
      seed = Math.floor(this.random() * 2 ** 31);
      this.seeds.set(role, seed);
    }
    return seed;
  }
}

export interface Figure {
  groupId: string;
  /** Ready for the scene, each label right after its box, with no `index`: Excalidraw orders them after the last. */
  elements: ExcalidrawElement[];
  /** NAME: what to select for typing the name: the box that holds it as a label, or the text under the figure. */
  nameTarget: string;
  /** The element that holds the name: the label or the text. */
  nameId: string;
}

type Point = [number, number];
type Skeleton = ExcalidrawElementSkeleton;

/** The space between a figure and the name under it. */
const NAME_GAP = 8;
/** Points on half an ellipse in a database's or a topic's outline: enough for a smooth hand-drawn curve. */
const ARC_STEPS = 12;
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Points along an ellipse centred on (cx, cy), from angle `from` to `to` (radians, y down: π/2 is the bottom). */
function arc(cx: number, cy: number, rx: number, ry: number, from: number, to: number): Point[] {
  const steps = Math.max(2, Math.round((ARC_STEPS * Math.abs(to - from)) / Math.PI));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = from + ((to - from) * i) / steps;
    return [round2(cx + rx * Math.cos(t)), round2(cy + ry * Math.sin(t))];
  });
}

/** The distance between the first two of `points`. */
const firstGap = ([a, b]: Point[]): number => (a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0);

/**
 * Points along the straight part of an outline from `from` to `to` (both left out), between curves whose points are
 * `gap` apart. Excalidraw draws a smooth curve through a line's points, which swings out past the end of a short gap
 * next to a much longer one, and wobbles where its points are many: from each end, the gaps start as long as the
 * curve's and double, so the straight part meets the curves cleanly and its middle is one stroke.
 */
function along(from: Point, to: Point, gap: number): Point[] {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const offsets: number[] = [];
  for (let step = Math.max(gap, 1), at = step; at < length / 2; step *= 2, at += step) offsets.push(at);
  return [...offsets, ...offsets.map((at) => length - at).reverse()].map((at) => [
    round2(from[0] + ((to[0] - from[0]) * at) / length),
    round2(from[1] + ((to[1] - from[1]) * at) / length),
  ]);
}

/** Builds one figure's skeletons; `box` holds all of a database, a table or a topic, the drawing above the others' names. */
class Builder {
  readonly skeletons: Skeleton[] = [];
  readonly groupId: string;
  private readonly ids = new Map<string, string>();

  constructor(
    readonly box: Box,
    readonly style: FigureStyle,
    readonly seeds: FigureSeeds,
    /** FIT: what a table's header needs over its usual height, for a name on more than one line. */
    readonly headerExtra = 0,
  ) {
    this.groupId = seeds.newId();
  }

  /** The planned width or height of the box with this role, or 0 when the figure has none. */
  size(role: string, side: 'width' | 'height'): number {
    const id = this.id(role);
    const skeleton = this.skeletons.find((planned) => planned.id === id) as Partial<Box> | undefined;
    return skeleton?.[side] ?? 0;
  }

  /** The id of the element with this role, new in each build (STABLE). */
  id(role: string): string {
    let id = this.ids.get(role);
    if (id === undefined) this.ids.set(role, (id = this.seeds.newId()));
    return id;
  }

  private common(role: string) {
    return { id: this.id(role), seed: this.seeds.seed(role), groupIds: [this.groupId], angle: 0 };
  }

  /** The figure's own strokes and fill. */
  private get stroke() {
    const { strokeColor, backgroundColor, fillStyle, strokeWidth, strokeStyle, roughness, opacity } = this.style;
    return { strokeColor, backgroundColor, fillStyle, strokeWidth, strokeStyle, roughness, opacity };
  }

  /** A text's font, colour and opacity; Excalidraw gives it the line height of its font. */
  private get font() {
    const { fontFamily, fontSize, strokeColor, opacity } = this.style;
    return { fontFamily, fontSize, strokeColor, opacity };
  }

  /** A rectangle over `area` (relative to the box), drawn or invisible (BODY), with an optional label. */
  rectangle(
    role: string,
    area: Box,
    options: {
      visible: boolean;
      rounded?: boolean;
      label?: { text: string; textAlign?: 'left'; verticalAlign?: 'top' };
    },
  ): void {
    const { label } = options;
    this.skeletons.push({
      type: 'rectangle',
      ...this.common(role),
      x: this.box.x + area.x,
      y: this.box.y + area.y,
      width: area.width,
      height: area.height,
      ...(options.visible
        ? this.stroke
        : { ...this.stroke, strokeColor: 'transparent', backgroundColor: 'transparent', opacity: 0 }),
      roundness: options.rounded && this.style.roundness === 'round' ? { type: ROUNDNESS.ADAPTIVE_RADIUS } : null,
      ...(label && {
        label: {
          ...this.font,
          ...{ id: this.id(`${role}-label`), seed: this.seeds.seed(`${role}-label`), groupIds: [this.groupId] },
          text: label.text,
          textAlign: label.textAlign ?? 'center',
          verticalAlign: label.verticalAlign ?? 'middle',
        } as never,
      }),
    });
  }

  /** A line through `points` (relative to the box); `curved` draws a smooth curve through them, as Excalidraw does. */
  line(role: string, points: Point[], curved = false): void {
    const [x0, y0] = points[0] ?? [0, 0];
    const relative = points.map(([x, y]): Point => [round2(x - x0), round2(y - y0)]);
    const xs = relative.map(([x]) => x);
    const ys = relative.map(([, y]) => y);
    this.skeletons.push({
      type: 'line',
      ...this.common(role),
      ...this.stroke,
      x: this.box.x + x0,
      y: this.box.y + y0,
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
      points: relative as never,
      roundness: curved ? { type: ROUNDNESS.PROPORTIONAL_RADIUS } : null,
    });
  }

  ellipse(role: string, area: Box): void {
    this.skeletons.push({
      type: 'ellipse',
      ...this.common(role),
      ...this.stroke,
      x: this.box.x + area.x,
      y: this.box.y + area.y,
      width: area.width,
      height: area.height,
      roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
    });
  }

  /** NAME: the text under the figure, centred on it (centred once measured: see buildFigure). */
  nameBelow(text: string): void {
    this.skeletons.push({
      type: 'text',
      ...this.common('name'),
      ...this.font,
      x: this.box.x + this.box.width / 2,
      y: this.box.y + this.box.height + NAME_GAP,
      text,
      textAlign: 'center',
      verticalAlign: 'top',
    });
  }
}

/** The shapes, drawn in a box of `width` x `height` at (0, 0). */
const DRAW: Record<FigureKind, (b: Builder, width: number, height: number) => void> = {
  // A cylinder: its outline (the lid's back edge, the sides and the base's front edge), closed so that a fill fills it,
  // the lid over it, and the body (with the name) under the lid. The outline is one smooth curve through its points
  // (see along), which starts and ends at the bottom, where the curve is level.
  database(b, w, h) {
    const rx = w / 2;
    const ry = Math.min(w * 0.125, h / 4);
    const lid = arc(rx, ry, rx, ry, Math.PI, 2 * Math.PI);
    const gap = firstGap(lid);
    b.line(
      'outline',
      [
        ...arc(rx, h - ry, rx, ry, Math.PI / 2, Math.PI),
        ...along([0, h - ry], [0, ry], gap),
        ...lid,
        ...along([w, ry], [w, h - ry], gap),
        ...arc(rx, h - ry, rx, ry, 0, Math.PI / 2),
      ],
      true,
    );
    b.ellipse('lid', { x: 0, y: 0, width: w, height: 2 * ry });
    b.rectangle(
      'body',
      { x: 0, y: 2 * ry, width: w, height: h - 2 * ry },
      { visible: false, label: { text: FIGURES.database.title } },
    );
  },
  // An envelope: the body, sharp so the flap starts at its corners, and the flap.
  message(b, w, h) {
    b.rectangle('body', { x: 0, y: 0, width: w, height: h }, { visible: true });
    b.line('flap', [
      [0, 0],
      [w / 2, h * 0.5],
      [w, 0],
    ]);
    b.nameBelow(FIGURES.message.title);
  },
  // A row of cells, about 32 px wide each.
  queue(b, w, h) {
    b.rectangle('body', { x: 0, y: 0, width: w, height: h }, { visible: true, rounded: true });
    const cells = Math.min(12, Math.max(2, Math.round(w / 32)));
    for (let i = 1; i < cells; i++)
      b.line(`cell-${i}`, [
        [(w * i) / cells, 0],
        [(w * i) / cells, h],
      ]);
    b.nameBelow(FIGURES.queue.title);
  },
  // A lightning bolt, closed so that a fill fills it.
  event(b, w, h) {
    b.rectangle('body', { x: 0, y: 0, width: w, height: h }, { visible: false });
    const bolt: Point[] = [
      [0.58, 0],
      [0.04, 0.58],
      [0.48, 0.58],
      [0.4, 1],
      [0.96, 0.4],
      [0.52, 0.4],
      [0.58, 0],
    ];
    b.line(
      'bolt',
      bolt.map(([x, y]) => [x * w, y * h]),
    );
    b.nameBelow(FIGURES.event.title);
  },
  // A header with the table's name over a box that lists its columns, both sharp so they meet edge to edge. The header
  // holds one line of its font (whose line height is at most 1.35) and the padding Excalidraw keeps around a label.
  table(b, w, h) {
    const header = Math.min(h / 2, Math.round(b.style.fontSize * 1.35 + 13)) + b.headerExtra;
    b.rectangle(
      'columns',
      { x: 0, y: header, width: w, height: h - header },
      { visible: true, label: { text: TABLE_COLUMNS, textAlign: 'left', verticalAlign: 'top' } },
    );
    b.rectangle(
      'body',
      { x: 0, y: 0, width: w, height: header },
      { visible: true, label: { text: FIGURES.table.title } },
    );
  },
  // A stick figure, as UML draws an actor.
  user(b, w, h) {
    b.rectangle('body', { x: 0, y: 0, width: w, height: h }, { visible: false });
    const head = Math.min(w * 0.6, h * 0.3);
    const shoulders = head + (h - head) * 0.18;
    const hips = head + (h - head) * 0.5;
    b.ellipse('head', { x: (w - head) / 2, y: 0, width: head, height: head });
    b.line('arms', [
      [0, shoulders],
      [w, shoulders],
    ]);
    b.line('torso', [
      [w / 2, head],
      [w / 2, hips],
    ]);
    b.line('legs', [
      [0, h],
      [w / 2, hips],
      [w, h],
    ]);
    b.nameBelow(FIGURES.user.title);
  },
  // A database on its side, as streams and pub/sub topics are drawn: its outline (the back of its left end, its top,
  // the outer edge of its right end and its bottom), closed so that a fill fills it, its right end over it, and the
  // body (with the name) left of that end. The outline is one smooth curve through its points (see along), which
  // starts and ends at the middle of the left end, where the curve is upright.
  topic(b, w, h) {
    const ry = h / 2;
    const rx = Math.min(h * 0.125, w / 4);
    const end = arc(w - rx, ry, rx, ry, -Math.PI / 2, Math.PI / 2);
    const gap = firstGap(end);
    b.line(
      'outline',
      [
        ...arc(rx, ry, rx, ry, Math.PI, 1.5 * Math.PI),
        ...along([rx, 0], [w - rx, 0], gap),
        ...end,
        ...along([w - rx, h], [rx, h], gap),
        ...arc(rx, ry, rx, ry, Math.PI / 2, Math.PI),
      ],
      true,
    );
    b.ellipse('end', { x: w - 2 * rx, y: 0, width: 2 * rx, height: h });
    b.rectangle(
      'body',
      { x: 0, y: 0, width: w - 2 * rx, height: h },
      { visible: false, label: { text: FIGURES.topic.title } },
    );
  },
};

/** The figure of `kind` in `box`, in `style`; the same `seeds` give the same strokes (STABLE). */
export function buildFigure(kind: FigureKind, box: Box, style: FigureStyle, seeds: FigureSeeds): Figure {
  let fitted = box;
  let headerExtra = 0;
  for (let attempt = 1; ; attempt++) {
    const builder = new Builder(fitted, style, seeds, headerExtra);
    DRAW[kind](builder, fitted.width, fitted.height);
    const converted = convertToExcalidrawElements(builder.skeletons, { regenerateIds: false });
    const built = (role: string, side: 'width' | 'height'): number =>
      converted.find((el) => el.id === builder.id(role))?.[side] ?? 0;
    // FIT: the sizes Excalidraw gave the boxes that hold a label: the body (a database's, a topic's, or a table's
    // header) and a table's columns. Growing a figure to them can change how its labels wrap only if it gets wider,
    // which a third build would take in.
    const need = { body: built('body', 'height'), columns: built('columns', 'height') };
    const wider = Math.max(
      built('body', 'width') - builder.size('body', 'width'),
      built('columns', 'width') - builder.size('columns', 'width'),
    );
    const fits =
      need.body <= builder.size('body', 'height') + 0.5 && need.columns <= builder.size('columns', 'height') + 0.5;
    if ((fits && wider < 0.5) || attempt === 3) return finish(builder, converted, box);
    ({ fitted, headerExtra } = grow(
      kind,
      { ...fitted, width: fitted.width + Math.max(0, wider) },
      style,
      headerExtra,
      need,
    ));
  }
}

/**
 * FIT: the box (and a table's header) in which the figure's layout gives its body and its columns at least the heights
 * in `need`. The layout alone, without building the elements: a database's lid grows with its height when the
 * database is low, so its body gets only part of each pixel, and a few rounds come within a fraction of one.
 */
function grow(
  kind: FigureKind,
  box: Box,
  style: FigureStyle,
  headerExtra: number,
  need: { body: number; columns: number },
): { fitted: Box; headerExtra: number } {
  let fitted = box;
  let extra = headerExtra;
  const seeds = new FigureSeeds();
  for (let round = 0; round < 64; round++) {
    const plan = new Builder(fitted, style, seeds, extra);
    DRAW[kind](plan, fitted.width, fitted.height);
    const body = Math.max(0, need.body - plan.size('body', 'height'));
    const columns = Math.max(0, need.columns - plan.size('columns', 'height'));
    if (body + columns < 0.01) break;
    if (kind === 'table') extra += body; // the header needs it; the columns keep their height
    fitted = { ...fitted, height: fitted.height + body + columns };
  }
  return { fitted, headerExtra: extra };
}

/** A built figure's elements in their order, with the name under a figure centred on it. */
function finish(builder: Builder, converted: readonly ExcalidrawElement[], box: Box): Figure {
  // Excalidraw lists a box's label at the end; it belongs right after its box, as Excalidraw puts it when you type one.
  const labels = new Map(
    converted.flatMap((el) => (el.type === 'text' && el.containerId ? [[el.containerId, el] as const] : [])),
  );
  const elements: ExcalidrawElement[] = [];
  for (const el of converted) {
    if (el.type === 'text' && el.containerId) continue;
    elements.push({ ...el, index: null });
    const label = labels.get(el.id);
    if (label) elements.push({ ...label, index: null });
  }
  const below = elements.find((el) => el.id === builder.id('name'));
  if (below) {
    // NAME: centred under the figure now that its width is measured.
    Object.assign(below, { x: box.x + (box.width - below.width) / 2 });
    return { groupId: builder.groupId, elements, nameTarget: below.id, nameId: below.id };
  }
  return { groupId: builder.groupId, elements, nameTarget: builder.id('body'), nameId: builder.id('body-label') };
}

/**
 * The box a click places a figure in: its size, centred on the point, its corner on the grid when the grid is on. The
 * name of a message, a queue, an event or a user goes under the box.
 */
export function boxAt(kind: FigureKind, x: number, y: number, gridSize: number | null): Box {
  const { width, height } = FIGURES[kind];
  const snap = (n: number): number => (gridSize ? Math.round(n / gridSize) * gridSize : n);
  return { x: snap(x - width / 2), y: snap(y - height / 2), width, height };
}

/**
 * The box a drag from `origin` to `point` sizes a figure in: never smaller than the figure's minimum, growing from the
 * origin; `keepProportions` (Shift) keeps the figure's own width to height.
 */
export function boxBetween(
  kind: FigureKind,
  origin: { x: number; y: number },
  point: { x: number; y: number },
  keepProportions: boolean,
): Box {
  const spec = FIGURES[kind];
  let width = Math.max(spec.minWidth, Math.abs(point.x - origin.x));
  let height = Math.max(spec.minHeight, Math.abs(point.y - origin.y));
  if (keepProportions) {
    const scale = Math.max(width / spec.width, height / spec.height);
    width = Math.max(spec.minWidth, spec.width * scale);
    height = Math.max(spec.minHeight, spec.height * scale);
  }
  return {
    x: point.x < origin.x ? origin.x - width : origin.x,
    y: point.y < origin.y ? origin.y - height : origin.y,
    width,
    height,
  };
}
