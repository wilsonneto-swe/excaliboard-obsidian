// The web version's drawing (web/drawing.ts) and its welcome drawing: which drawing a visit starts with, what a link
// on a shape does, and a welcome drawing that opens as it is and lists the figures' real keys.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkScene } from '../src/editor';
import { SOURCE } from '../src/constants';
import { keysOf } from '../src/figure-tools';
import { FIGURES, FIGURE_KINDS } from '../src/figures';
import { parseScene, type SceneData } from '../src/scene';
import { linkTarget, startingDrawing } from '../web/drawing';

const WELCOME_TEXT = readFileSync('web/welcome.excalidraw', 'utf8');
const parsed = parseScene(WELCOME_TEXT);
if (!parsed.ok) throw new Error(parsed.error);
const WELCOME = parsed.scene;
const SAMPLE = parseScene(readFileSync('tests/fixtures/sample.excalidraw', 'utf8'));
if (!SAMPLE.ok) throw new Error(SAMPLE.error);

describe('KEEP: the drawing a visit starts with', () => {
  it('is the welcome drawing on a first visit, fitted into the window', () => {
    expect(startingDrawing(null, WELCOME)).toEqual({ scene: WELCOME, view: null });
  });

  it('is the drawing kept from the last visit, at its last view', () => {
    const view = { scrollX: 10, scrollY: 20, zoom: 1.5 };
    const kept = startingDrawing({ text: JSON.stringify(SAMPLE.scene), view }, WELCOME);
    expect(kept.view).toEqual(view);
    expect(kept.scene.elements.map((el) => el.id)).toEqual(SAMPLE.scene.elements.map((el) => el.id));
  });

  it('is the welcome drawing again when the kept one no longer opens', () => {
    const unknown = {
      ...SAMPLE.scene,
      elements: [{ id: 'note', type: 'stickynote', x: 0, y: 0 }],
    } as unknown as SceneData;
    for (const text of ['{"type": "excalidraw", "elements": [', JSON.stringify(unknown), '"nothing"'])
      expect(startingDrawing({ text, view: null }, WELCOME).scene, text).toBe(WELCOME);
  });
});

describe('LINKS on the web', () => {
  it('open web addresses and other schemes, never a dangerous one', () => {
    expect(linkTarget('https://example.com/docs')).toEqual({ url: 'https://example.com/docs' });
    expect(linkTarget('mailto:team@example.com')).toEqual({ url: 'mailto:team@example.com' });
    expect(linkTarget(' www.example.com ')).toEqual({ url: 'https://www.example.com' });
    expect(linkTarget('example.com/docs')).toEqual({ url: 'https://example.com/docs' });
    expect(linkTarget('javascript:alert(1)')).toBeNull();
    expect(linkTarget('file:///etc/hosts')).toBeNull();
  });

  it('name a note for anything else, which only the plugin can open', () => {
    expect(linkTarget('[[Sharding]]')).toEqual({ note: 'Sharding' });
    expect(linkTarget('[[Sharding|the sharding notes]]')).toEqual({ note: 'Sharding' });
    expect(linkTarget('Sharding')).toEqual({ note: 'Sharding' });
  });
});

describe('the welcome drawing', () => {
  it('opens as it is, names Excaliboard as its source and binds every arrow at both ends', () => {
    expect(checkScene(WELCOME)).toBeNull();
    expect(WELCOME['source']).toBe(SOURCE);
    const arrows = WELCOME.elements.filter((el) => el.type === 'arrow') as unknown as Record<string, unknown>[];
    expect(arrows.length).toBeGreaterThan(0);
    for (const arrow of arrows) expect([arrow['startBinding'], arrow['endBinding']]).not.toContain(null);
  });

  it("lists every figure's key as the toolbar has it", () => {
    const texts = (WELCOME.elements as unknown as { text?: string }[]).map(({ text }) => text ?? '').join('\n');
    for (const kind of FIGURE_KINDS) {
      const key = keysOf(kind).split(' or ')[0];
      expect(texts, kind).toContain(`${key} ${FIGURES[kind].title.toLowerCase()}`);
    }
  });
});
