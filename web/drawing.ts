/**
 * The web version's drawings (web/app.tsx): reading a board's text, keeping it as it changes, and what a link on a
 * shape does. Nothing here touches the page or the browser's storage.
 *  - KEEP: the open board is kept in the browser as it changes (web/boards-model.ts). A change counts as kept only
 *    once the browser has stored it: one the browser refuses (its storage full) is tried again at the next change, and
 *    the page warns once that the boards should be downloaded. Changes are kept one at a time, each compared
 *    with the last one stored, so that a change undone while its write was pending is kept too. After a write the
 *    browser refused, nothing counts as kept until a write succeeds: a change undone back to the drawing stored is
 *    written too, so that the refused one, which the page keeps in memory meanwhile, doesn't stay. A board as it was
 *    opened counts as kept (settle), so opening a board doesn't write it.
 *  - LINKS: a web address opens in a new tab, as in the plugin (src/links.ts); a link with a dangerous scheme never
 *    opens; anything else names a note, which only the plugin can open.
 */
import { checkScene, type ViewState } from '../src/editor';
import { BLOCKED_SCHEME, SCHEME, WEB_ADDRESS } from '../src/links';
import { parseScene, type SceneData } from '../src/scene';

/** A drawing's text as a scene this Excalidraw opens as it is, or null: not a drawing, or one it would cut. */
export function sceneOf(text: string): SceneData | null {
  const parsed = parseScene(text);
  return parsed.ok && checkScene(parsed.scene) === null ? parsed.scene : null;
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

  /** KEEP: the drawing as it was opened, which is stored already. */
  settle(fingerprint: string, view: ViewState | null): void {
    this.keptFingerprint = fingerprint;
    this.keptView = JSON.stringify(view);
  }

  /** Whether the drawing with this fingerprint is the one last stored. */
  isKept(fingerprint: string): boolean {
    return fingerprint === this.keptFingerprint;
  }

  /** Resolves once the keeping asked for so far is done. */
  idle(): Promise<void> {
    return this.last;
  }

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
        this.store.text(text()).then((stored) => {
          this.keptFingerprint = stored ? fingerprint : null;
          this.settled(stored);
        }),
      );
    const viewKey = JSON.stringify(view);
    if (view && viewKey !== this.keptView)
      writes.push(
        this.store.view(view).then((stored) => {
          this.keptView = stored ? viewKey : '';
          this.settled(stored);
        }),
      );
    await Promise.all(writes);
  }

  private settled(stored: boolean): void {
    if (stored) this.warned = false;
    else if (!this.warned) {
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
