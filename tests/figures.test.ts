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
    // An invisible body, the envelope's outline, its flap, the badge and its bolt.
    expect(types('event')).toEqual(['rectangle', 'line', 'line', 'line', 'line', 'text']);
    expect(types('table')).toEqual(['rectangle', 'text', 'rectangle', 'text']);
    expect(types('user')).toEqual(['rectangle', 'ellipse', 'line', 'line', 'line', 'text']);
    expect(types('topic')).toEqual(['line', 'ellipse', 'rectangle', 'text']);
    // A pipe, its two lanes (three partitions) and its name under it.
    expect(types('stream')).toEqual(['line', 'ellipse', 'rectangle', 'line', 'line', 'text']);
    // The body, the screen, the speaker and the home bar.
    expect(types('phone')).toEqual(['rectangle', 'line', 'line', 'line', 'text']);
    // The window, its title bar, three dots and the address bar.
    expect(types('browser')).toEqual(['rectangle', ...Array<string>(5).fill('line'), 'text']);
    expect(types('model')).toEqual(['rectangle', 'line', 'line', 'text']);
    // 3 x 4 + 4 x 2 edges, then 3 + 4 + 2 nodes over them.
    expect(types('network')).toEqual(['rectangle', ...Array<string>(29).fill('line'), 'text']);
    // The chip and its name, then three pins on each side.
    expect(types('llm')).toEqual(['rectangle', 'text', ...Array<string>(12).fill('line')]);
    // The head, the antenna and its tip, two eyes, the mouth and two ears.
    expect(types('agent')).toEqual(['rectangle', ...Array<string>(7).fill('line'), 'text']);
    // The circle going round, its arrowhead and the star.
    expect(types('loop')).toEqual(['rectangle', 'line', 'line', 'line', 'text']);
  });

  it('closes the lines that are shapes (outlines, a badge, dots, stars, a screen), as Excalidraw recognises a closed line', () => {
    const closed = (el: ExcalidrawElement | undefined): boolean => {
      const points = get(el, 'points') as [number, number][];
      const [first, last] = [points.at(0), points.at(-1)];
      return !!first && !!last && Math.hypot(last[0] - first[0], last[1] - first[1]) < 0.01;
    };
    const lines = (kind: FigureKind) => ofType(build(kind).elements, 'line');
    expect(closed(lines('database')[0])).toBe(true);
    expect(closed(lines('topic')[0])).toBe(true);
    expect(lines('event').map(closed)).toEqual([true, false, true, true]); // the flap is open
    expect(lines('phone').map(closed)).toEqual([true, false, false]);
    expect(lines('browser').map(closed)).toEqual([false, true, true, true, true]);
    expect(lines('model').map(closed)).toEqual([true, true]);
    expect(lines('network').slice(20).every(closed)).toBe(true);
    expect(lines('agent').map(closed)).toEqual([false, true, true, true, false, true, true]);
    expect(lines('loop').map(closed)).toEqual([false, false, true]);
  });
});

describe('BODY', () => {
  it('is the outline of a figure that is a box, in its style', () => {
    for (const kind of ['message', 'queue', 'phone', 'browser', 'model'] as const) {
      const [body] = ofType(build(kind).elements, 'rectangle');
      expect(body, kind).toMatchObject({ ...BOX, strokeColor: '#1971c2', backgroundColor: '#a5d8ff', opacity: 80 });
    }
    // A chip inside its pins (an eighth of the box on each side), a robot's head under its antenna, between its ears.
    expect(ofType(build('llm').elements, 'rectangle')[0]).toMatchObject({ x: 130, y: 60, width: 180, height: 120 });
    expect(ofType(build('agent').elements, 'rectangle')[0]).toMatchObject({
      x: 124,
      y: expect.closeTo(81.6, 6) as number,
      width: 192,
      height: expect.closeTo(118.4, 6) as number,
    });
    const [columns, header] = ofType(build('table').elements, 'rectangle');
    expect(header).toMatchObject({ x: 100, y: 40, width: 240, height: 51, strokeColor: '#1971c2', opacity: 80 });
    expect(columns).toMatchObject({ x: 100, y: 91, width: 240, height: 109, strokeColor: '#1971c2', opacity: 80 });
  });

  it("is an event's envelope, invisible under its outline, which ends at the centre of its badge", () => {
    // The badge is a disc 46% of the box's smaller side across, centred on the envelope's corner.
    const [body] = ofType(build('event').elements, 'rectangle');
    expect(body).toMatchObject({
      x: 100,
      y: 40,
      width: expect.closeTo(203.2, 6) as number,
      height: expect.closeTo(123.2, 6) as number,
      opacity: 0,
    });
  });

  it('is invisible around a user, a network and a loop, whatever colour, fill or stroke the figure is given later', () => {
    for (const kind of ['user', 'network', 'loop'] as const) {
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

  it('is the invisible part of a topic or a stream left of its end, so that arrows from the right bind to the end', () => {
    for (const kind of ['topic', 'stream'] as const) {
      const { elements } = build(kind);
      const [end] = ofType(elements, 'ellipse');
      const [body] = ofType(elements, 'rectangle');
      expect(end, kind).toMatchObject({ x: 300, y: 40, width: 40, height: 160 }); // an eighth of the height a side
      expect(body, kind).toMatchObject({ x: 100, y: 40, width: 200, height: 160, opacity: 0 });
    }
    // A stream's lanes run along its body to its end, a third and two thirds down: three partitions.
    const lanes = ofType(build('stream').elements, 'line').slice(1);
    expect(lanes.map((lane) => [lane.x, lane.width])).toEqual([
      [120, 180],
      [120, 180],
    ]);
    expect(lanes[0]?.y).toBeCloseTo(40 + 160 / 3);
    expect(lanes[1]?.y).toBeCloseTo(40 + (2 * 160) / 3);
  });

  it('DETAILS: draws only the body as a shape arrows bind to; what is inside or on it is lines', () => {
    for (const kind of ['event', 'phone', 'browser', 'model', 'network', 'llm', 'agent', 'loop'] as const) {
      const { elements } = build(kind);
      const bindable = elements.filter((el) => el.type === 'rectangle' || el.type === 'ellipse');
      expect(bindable.map((el) => el.id), kind).toEqual([elements[0]?.id]);
    }
  });

  it("DETAILS: fills a dot with the stroke's colour, and draws nothing over a stroke to hide it", () => {
    const fills = (kind: FigureKind) =>
      ofType(build(kind).elements, 'line').flatMap((el) =>
        el.fillStyle === 'solid' && el.backgroundColor !== '#a5d8ff' ? [el.backgroundColor] : [],
      );
    expect(fills('browser')).toEqual(Array<string>(3).fill('#1971c2'));
    expect(fills('agent')).toEqual(Array<string>(3).fill('#1971c2')); // the antenna's tip and the eyes
    expect(fills('event')).toEqual([]);
    expect(fills('network')).toEqual([]);
  });

  it("DETAILS: goes round what it doesn't cover: the envelope round its badge, a network's edges to its nodes", () => {
    const absolute = (el: ExcalidrawElement) =>
      (get(el, 'points') as [number, number][]).map(([x, y]): [number, number] => [el.x + x, el.y + y]);
    // The envelope keeps out of the badge's disc, centred on the envelope's corner.
    const [envelope, , badge] = ofType(build('event').elements, 'line') as [
      ExcalidrawElement,
      ExcalidrawElement,
      ExcalidrawElement,
    ];
    const [cx, cy, r] = [100 + 203.2, 40 + 123.2, badge.width / 2];
    for (const [x, y] of absolute(envelope)) expect(Math.hypot(x - cx, y - cy)).toBeGreaterThanOrEqual(r);
    // Each edge of a network starts and ends on a node's rim.
    const lines = ofType(build('network').elements, 'line');
    const nodes = lines.slice(20).map((node) => {
      const points = absolute(node);
      const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
      const [left, right] = [Math.min(...xs), Math.max(...xs)];
      return { x: (left + right) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, r: (right - left) / 2 };
    });
    for (const edge of lines.slice(0, 20))
      for (const [x, y] of absolute(edge))
        expect(Math.min(...nodes.map((node) => Math.abs(Math.hypot(x - node.x, y - node.y) - node.r)))).toBeLessThan(0.6);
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
  it("is the label of a database's, a topic's or an LLM's body, and of a table's header over its columns, right after its box", () => {
    for (const kind of ['database', 'topic', 'llm', 'table'] as const) {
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
    for (const kind of ['message', 'queue', 'event', 'user', 'stream', 'phone', 'browser', 'model', 'network', 'agent', 'loop'] as const) {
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

  it('grows an LLM too small for its name, so the name stays on the chip and the chip inside its pins', () => {
    // At 80 px, one letter (40 px here) is wider than the chip's 30 px: Excalidraw widens the chip, not only taller.
    const { elements } = build('llm', { x: 0, y: 0, width: 40, height: 40 }, { ...STYLE, fontSize: 80 });
    const [chip, label, ...pins] = elements as [ExcalidrawElement, ExcalidrawElement, ...ExcalidrawElement[]];
    expect(label.y + label.height).toBeLessThanOrEqual(chip.y + chip.height + 0.01);
    expect(label.x + label.width).toBeLessThanOrEqual(chip.x + chip.width + 0.01);
    expect(chip.height).toBeGreaterThan(30);
    // The pins on the right start where the chip ends, and those on the left end where it starts.
    const right = pins.filter((_, i) => i % 4 === 3);
    const left = pins.filter((_, i) => i % 4 === 2);
    for (const pin of right) expect(pin.x).toBeCloseTo(chip.x + chip.width, 1);
    for (const pin of left) expect(pin.x + pin.width).toBeCloseTo(chip.x, 1);
  });

  it("grows a narrow topic too small for its name's letters, so its body, and the name, end where its end begins", () => {
    // At 36 px, a letter and the padding are wider than a 40 x 30 topic's body. Narrower than half its height, the
    // topic's body gets half of each pixel it widens by, and all of it from there.
    const { elements } = build('topic', { x: 0, y: 0, width: 40, height: 30 }, { ...STYLE, fontSize: 36 });
    const [end] = ofType(elements, 'ellipse');
    const [body] = ofType(elements, 'rectangle');
    const [label] = ofType(elements, 'text');
    expect(body!.x + body!.width).toBeLessThanOrEqual(end!.x + 0.5);
    expect(label!.x + label!.width).toBeLessThanOrEqual(end!.x + 0.5);
    expect(end!.x).toBeGreaterThan(20); // it grew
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
  it("draws every visible stroke in the editor's current style, and fills in it what isn't a filled detail", () => {
    const ownFill = (el: ExcalidrawElement) => el.fillStyle === 'solid' && el.backgroundColor === '#1971c2';
    for (const kind of FIGURE_KINDS)
      for (const el of build(kind).elements.filter((el) => el.type !== 'text' && el.opacity !== 0)) {
        expect(el, `${kind} ${el.type}`).toMatchObject({
          strokeColor: '#1971c2',
          strokeWidth: 2,
          strokeStyle: 'dashed',
          roughness: 2,
          opacity: 80,
        });
        if (!ownFill(el))
          expect(el, `${kind} ${el.type}`).toMatchObject({ backgroundColor: '#a5d8ff', fillStyle: 'hachure' });
      }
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
