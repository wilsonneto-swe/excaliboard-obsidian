/**
 * The web version's drawing (web/app.tsx): which one a visit starts with, and what a link on a shape does. Nothing
 * here touches the page or the browser's storage.
 *  - KEEP: the drawing in progress is kept in the browser (web/drawing-store.ts) and comes back on the next visit, at
 *    its last view. A first visit, or a kept drawing that no longer opens, starts with the welcome drawing. A change
 *    counts as kept only once the browser has stored it: one the browser refuses (its storage full) is tried again at
 *    the next change, and the page warns once that the drawing should be saved to a file. Changes are kept one at a
 *    time, each compared with the last one stored, so that a change undone while its write was pending is kept too.
 *  - LINKS: a web address opens in a new tab, as in the plugin (src/links.ts); a link with a dangerous scheme never
 *    opens; anything else names a note, which only the plugin can open.
 */
import { checkScene, type ViewState } from '../src/editor';
import { BLOCKED_SCHEME, SCHEME, WEB_ADDRESS } from '../src/links';
import { parseScene, type SceneData } from '../src/scene';

/** KEEP: what the browser keeps of the drawing in progress. */
export interface KeptDrawing {
  /** The drawing as the plugin would save it: plain Excalidraw JSON. */
  text: string;
  view: ViewState | null;
}

/** KEEP: the drawing a visit starts with, and where it opens (null: fitted into the window). */
export function startingDrawing(
  kept: KeptDrawing | null,
  welcome: SceneData,
): { scene: SceneData; view: ViewState | null } {
  if (kept) {
    const parsed = parseScene(kept.text);
    if (parsed.ok && checkScene(parsed.scene) === null) return { scene: parsed.scene, view: kept.view };
  }
  return { scene: welcome, view: null };
}

/** KEEP: where the drawing is kept; each resolves with whether the browser stored it. */
export interface DrawingStore {
  text(text: string): Promise<boolean>;
  view(view: ViewState): Promise<boolean>;
}

/** KEEP: keeps the drawing and its view as they change, and says once when the browser stops keeping them. */
export class Keeper {
  private keptFingerprint: string | null = null;
  private keptView = '';
  private warned = false;
  /** The keeping in progress: the next waits for it, so it compares with what was last stored. */
  private last: Promise<void> = Promise.resolve();

  constructor(
    private readonly store: DrawingStore,
    private readonly warn: () => void,
  ) {}

  /**
   * Keeps the drawing if it changed since it was last kept (`text` makes it), and the view if it moved, once the
   * keeping before it is done.
   */
  keep(fingerprint: string, text: () => string, view: ViewState | null): Promise<void> {
    const next = this.last.then(() => this.write(fingerprint, text, view));
    this.last = next.catch(() => undefined);
    return next;
  }

  private async write(fingerprint: string, text: () => string, view: ViewState | null): Promise<void> {
    const writes: Promise<void>[] = [];
    if (fingerprint !== this.keptFingerprint)
      writes.push(
        this.store.text(text()).then((stored) =>
          this.settle(stored, () => {
            this.keptFingerprint = fingerprint;
          }),
        ),
      );
    const viewKey = JSON.stringify(view);
    if (view && viewKey !== this.keptView)
      writes.push(
        this.store.view(view).then((stored) =>
          this.settle(stored, () => {
            this.keptView = viewKey;
          }),
        ),
      );
    await Promise.all(writes);
  }

  private settle(stored: boolean, kept: () => void): void {
    if (stored) {
      kept();
      this.warned = false;
    } else if (!this.warned) {
      this.warned = true;
      this.warn();
    }
  }
}

/** LINKS: the address to open in a new tab, the note a link names, or null for a link that never opens. */
export function linkTarget(link: string): { url: string } | { note: string } | null {
  const text = link.trim();
  if (SCHEME.test(text)) return BLOCKED_SCHEME.test(text) ? null : { url: text };
  if (WEB_ADDRESS.test(text)) return { url: `https://${text}` };
  return { note: text.replace(/^\[\[/, '').replace(/\]\]$/, '').split('|')[0] ?? text };
}
