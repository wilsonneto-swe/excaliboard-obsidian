// The figures (src/figures.ts) against the real library: Excalidraw 0.18.1's own elements, in one group, with a body
// that takes arrows and a name, in the editor's current style.
import { restoreElements, setCustomTextMetricsProvider } from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { describe, expect, it } from 'vitest';
import { checkScene } from '../src/editor';
import {
  FIGURES,
  FIGURE_KINDS,
  FigureSeeds,
  TABLE_COLUMNS,
  boxAt,
  boxBetween,
  buildFigure,
  type FigureKind,
  type FigureStyle,
} from '../src/figures';
import type { SceneData } from '../src/scene';

// jsdom has no canvas to measure text with: here a character is half as wide as its font is tall.
setCustomTextMetricsProvider({ getLineWidth: (text, font) => text.length * Number.parseFloat(font) * 0.5 });

const STYLE: FigureStyle = {
  strokeColor: '#1971c2',
  backgroundColor: '#a5d8ff',
  fillStyle: 'hachure',
  strokeWidth: 2,
  strokeStyle: 'dashed',
  roughness: 2,
  opacity: 80,
  fontFamily: 6,
  fontSize: 28,
  roundness: 'round',
};
const BOX = { x: 100, y: 40, width: 240, height: 160 };
const build = (kind: FigureKind, box = BOX, style = STYLE) => buildFigure(kind, box, style, new FigureSeeds());
const get = (element: ExcalidrawElement | undefined, key: string): unknown =>
  (element as unknown as Record<string, unknown> | undefined)?.[key];
const ofType = (elements: readonly ExcalidrawElement[], type: string) => elements.filter((el) => el.type === type);
const scene = (elements: readonly ExcalidrawElement[]): SceneData =>
  ({ type: 'excalidraw', elements, appState: {}, files: {} }) as unknown as SceneData;

describe('PLAIN: a figure', () => {
  it('is elements Excalidraw 0.18.1 loads as they are, in one group, ordered by Excalidraw when they go in', () => {
    for (const kind of FIGURE_KINDS) {
      const { elements, groupId } = build(kind);
      expect(checkScene(scene(elements)), kind).toBeNull();
      expect(restoreElements(elements, null), kind).toHaveLength(elements.length);
      expect(new Set(elements.map((el) => el.id)).size, kind).toBe(elements.length);
      for (const el of elements) {
        expect(el.groupIds, `${kind} ${el.type}`).toEqual([groupId]);
        expect(el.index, `${kind} ${el.type}`).toBeNull();
      }
    }
  });

  it('is drawn with the elements a reader of the file expects', () => {
    const types = (kind: FigureKind) => build(kind).elements.map((el) => el.type);
    expect(types('database')).toEqual(['line', 'ellipse', 'rectangle', 'text']);
    expect(types('message')).toEqual(['rectangle', 'line', 'text']);
    // A queue's cells are about 32 px wide: 8 across 240 px, between 7 lines.
    expect(types('queue')).toEqual(['rectangle', ...Array<string>(7).fill('line'), 'text']);
    expect(types('event')).toEqual(['rectangle', 'line', 'text']);
    expect(types('table')).toEqual(['rectangle', 'text', 'rectangle', 'text']);
    expect(types('user')).toEqual(['rectangle', 'ellipse', 'line', 'line', 'line', 'text']);
    expect(types('topic')).toEqual(['line', 'ellipse', 'rectangle', 'text']);
  });

  it("closes the outlines a fill fills, a database's, a topic's and a bolt's, as Excalidraw recognises a closed line", () => {
    for (const kind of ['database', 'topic', 'event'] as const) {
      const [outline] = ofType(build(kind).elements, 'line');
      const points = get(outline, 'points') as [number, number][];
      expect(points.at(0), kind).toEqual([0, 0]);
      expect(points.at(-1), kind).toEqual([0, 0]);
    }
  });
});

describe('BODY', () => {
  it('is the outline of a figure that is a box, in its style', () => {
    for (const kind of ['message', 'queue'] as const) {
      const [body] = ofType(build(kind).elements, 'rectangle');
      expect(body, kind).toMatchObject({ ...BOX, strokeColor: '#1971c2', backgroundColor: '#a5d8ff', opacity: 80 });
    }
    const [columns, header] = ofType(build('table').elements, 'rectangle');
    expect(header).toMatchObject({ x: 100, y: 40, width: 240, height: 51, strokeColor: '#1971c2', opacity: 80 });
    expect(columns).toMatchObject({ x: 100, y: 91, width: 240, height: 109, strokeColor: '#1971c2', opacity: 80 });
  });

  it('is invisible around a user and an event, whatever colour, fill or stroke the figure is given later', () => {
    for (const kind of ['user', 'event'] as const) {
      const [body] = ofType(build(kind).elements, 'rectangle');
      expect(body, kind).toMatchObject({
        ...BOX,
        strokeColor: 'transparent',
        backgroundColor: 'transparent',
        opacity: 0,
      });
    }
  });

  it('is the invisible part of a database under its lid, so that arrows from above bind to the lid', () => {
    const { elements } = build('database');
    const [lid] = ofType(elements, 'ellipse');
    const [body] = ofType(elements, 'rectangle');
    expect(lid).toMatchObject({ x: 100, y: 40, width: 240, height: 60 }); // the lid is a quarter of the width tall
    expect(body).toMatchObject({ x: 100, y: 100, width: 240, height: 100, opacity: 0, strokeColor: 'transparent' });
  });

  it('is the invisible part of a topic left of its end, so that arrows from the right bind to the end', () => {
    const { elements } = build('topic');
    const [end] = ofType(elements, 'ellipse');
    const [body] = ofType(elements, 'rectangle');
    expect(end).toMatchObject({ x: 300, y: 40, width: 40, height: 160 }); // an eighth of the height on each side
    expect(body).toMatchObject({ x: 100, y: 40, width: 200, height: 160, opacity: 0, strokeColor: 'transparent' });
  });

  it('rounds the corners of a queue as the editor rounds them, and never an envelope or a table, whose lines meet them', () => {
    const roundness = (kind: FigureKind, edges: FigureStyle['roundness']) =>
      ofType(build(kind, BOX, { ...STYLE, roundness: edges }).elements, 'rectangle').map((el) => el.roundness);
    expect(roundness('queue', 'round')).toEqual([{ type: 3 }]);
    expect(roundness('queue', 'sharp')).toEqual([null]);
    expect(roundness('message', 'round')).toEqual([null]);
    expect(roundness('table', 'round')).toEqual([null, null]);
  });
});

describe('NAME', () => {
  it("is the label of a database's or a topic's body, and of a table's header over its columns, right after its box", () => {
    for (const kind of ['database', 'topic', 'table'] as const) {
      const { elements, nameTarget, nameId } = build(kind);
      const body = elements.find((el) => el.id === nameTarget);
      const name = elements.find((el) => el.id === nameId);
      expect(body?.type, kind).toBe('rectangle');
      expect(name, kind).toMatchObject({ type: 'text', text: FIGURES[kind].title, containerId: nameTarget });
      expect(body?.boundElements, kind).toEqual([{ type: 'text', id: nameId }]);
      expect(elements.indexOf(name!), kind).toBe(elements.indexOf(body!) + 1);
    }
    const columns = build('table').elements.find((el) => get(el, 'text') === TABLE_COLUMNS);
    expect(columns).toMatchObject({ textAlign: 'left', verticalAlign: 'top' });
  });

  it('is a text under the other figures, centred on them, which Excalidraw keeps centred as it grows', () => {
    for (const kind of ['message', 'queue', 'event', 'user'] as const) {
      const { elements, nameTarget, nameId } = build(kind);
      const name = elements.find((el) => el.id === nameId)!;
      expect(nameTarget, kind).toBe(nameId);
      expect(name, kind).toMatchObject({ type: 'text', text: FIGURES[kind].title, containerId: null });
      expect(name, kind).toMatchObject({ textAlign: 'center', y: BOX.y + BOX.height + 8 });
      expect(name.x + name.width / 2, kind).toBeCloseTo(BOX.x + BOX.width / 2);
      expect(name.width, kind).toBe(FIGURES[kind].title.length * 14); // measured, in the figure's font size
    }
  });

  it("is in the editor's current font, size, colour and opacity", () => {
    for (const kind of FIGURE_KINDS)
      for (const text of ofType(build(kind).elements, 'text'))
        expect(text, kind).toMatchObject({ fontFamily: 6, fontSize: 28, strokeColor: '#1971c2', opacity: 80 });
  });
});

describe('FIT', () => {
  /** An element's box on the canvas, its points included. */
  const bounds = (el: ExcalidrawElement) => {
    const points = (get(el, 'points') as [number, number][] | undefined) ?? [[0, 0]];
    const ys = points.map(([, y]) => el.y + y);
    return { top: Math.min(el.y, ...ys), bottom: Math.max(el.y + (points.length > 1 ? 0 : el.height), ...ys) };
  };

  it('grows a database too small for its name, so the name stays inside the cylinder', () => {
    const { elements } = build('database', { x: 0, y: 0, width: 40, height: 40 }, { ...STYLE, fontSize: 36 });
    const [outline, , body, label] = elements as [
      ExcalidrawElement,
      ExcalidrawElement,
      ExcalidrawElement,
      ExcalidrawElement,
    ];
    expect(label.y + label.height).toBeLessThanOrEqual(body.y + body.height);
    expect(body.y + body.height).toBeCloseTo(bounds(outline).bottom, 0); // the cylinder ends where its body ends
    expect(body.y + body.height).toBeGreaterThan(40);
  });

  it('grows a low, wide database until its body holds its name, though its lid grows with it', () => {
    // A database lower than half its width has a lid a quarter of its height: its body gets half of each pixel.
    const { elements } = build('database', { x: 0, y: 0, width: 1000, height: 40 }, { ...STYLE, fontSize: 80 });
    const [outline, lid, body, label] = elements as [
      ExcalidrawElement,
      ExcalidrawElement,
      ExcalidrawElement,
      ExcalidrawElement,
    ];
    // Its name is one line, 80 px x 1.35 (Nunito) + 10 px of padding: the body needs 118 px, under a lid of 118 px.
    expect(body.height).toBeCloseTo(118, 0);
    expect(lid.height).toBeCloseTo(118, 0);
    expect(label.y + label.height).toBeLessThanOrEqual(body.y + body.height + 0.01);
    expect(body.y + body.height).toBeCloseTo(bounds(outline).bottom, 0);
  });

  it("gives a narrow table's header the lines its name needs, with the columns right under it", () => {
    const { elements } = build('table', { x: 0, y: 0, width: 80, height: 80 }, { ...STYLE, fontSize: 36 });
    const [columns, columnsLabel, header, headerLabel] = elements as [
      ExcalidrawElement,
      ExcalidrawElement,
      ExcalidrawElement,
      ExcalidrawElement,
    ];
    expect(headerLabel.y + headerLabel.height).toBeLessThanOrEqual(header.y + header.height);
    expect(columns.y).toBeCloseTo(header.y + header.height);
    expect(columnsLabel.y + columnsLabel.height).toBeLessThanOrEqual(columns.y + columns.height);
  });
});

describe('STYLE', () => {
  it("draws every visible stroke in the editor's current style", () => {
    for (const kind of FIGURE_KINDS)
      for (const el of build(kind).elements.filter((el) => el.type !== 'text' && el.opacity !== 0))
        expect(el, `${kind} ${el.type}`).toMatchObject({
          strokeColor: '#1971c2',
          backgroundColor: '#a5d8ff',
          fillStyle: 'hachure',
          strokeWidth: 2,
          strokeStyle: 'dashed',
          roughness: 2,
          opacity: 80,
        });
  });
});

describe('STABLE: a figure dragged to size', () => {
  it('keeps its hand-drawn strokes from one box to the next, with new ids each time', () => {
    const seeds = new FigureSeeds();
    const small = buildFigure('database', { x: 0, y: 0, width: 40, height: 40 }, STYLE, seeds);
    const large = buildFigure('database', { x: 0, y: 0, width: 200, height: 240 }, STYLE, seeds);
    expect(large.elements.map((el) => el.seed)).toEqual(small.elements.map((el) => el.seed));
    for (const el of large.elements) expect(small.elements.map(({ id }) => id)).not.toContain(el.id);
    expect(large.groupId).not.toBe(small.groupId);
  });
});

describe('placing', () => {
  it('centres a figure at its size on a click, with its corner on the grid when the grid is on', () => {
    expect(boxAt('database', 300, 200, null)).toEqual({ x: 240, y: 130, width: 120, height: 140 });
    expect(boxAt('database', 305, 207, 20)).toEqual({ x: 240, y: 140, width: 120, height: 140 });
    expect(boxAt('user', 0, 0, null)).toEqual({ x: -20, y: -40, width: 40, height: 80 });
  });

  it('sizes a figure from where a drag started, in any direction, never under its smallest size', () => {
    const origin = { x: 100, y: 100 };
    expect(boxBetween('queue', origin, { x: 400, y: 160 }, false)).toEqual({ x: 100, y: 100, width: 300, height: 60 });
    expect(boxBetween('queue', origin, { x: 40, y: 20 }, false)).toEqual({ x: 40, y: 20, width: 60, height: 80 });
    expect(boxBetween('queue', origin, { x: 101, y: 101 }, false)).toEqual({ x: 100, y: 100, width: 60, height: 20 });
  });

  it("keeps a figure's own proportions when the drag holds Shift", () => {
    expect(boxBetween('user', { x: 0, y: 0 }, { x: 30, y: 200 }, true)).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 200,
    });
    expect(boxBetween('user', { x: 0, y: 0 }, { x: -80, y: 20 }, true)).toEqual({
      x: -80,
      y: 0,
      width: 80,
      height: 160,
    });
  });
});
