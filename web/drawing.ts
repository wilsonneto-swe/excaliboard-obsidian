/**
 * The web version's drawing (web/app.tsx): which one a visit starts with, and what a link on a shape does. Nothing
 * here touches the page or the browser's storage.
 *  - KEEP: the drawing in progress is kept in the browser (web/drawing-store.ts) and comes back on the next visit, at
 *    its last view. A first visit, or a kept drawing that no longer opens, starts with the welcome drawing.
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

/** LINKS: the address to open in a new tab, the note a link names, or null for a link that never opens. */
export function linkTarget(link: string): { url: string } | { note: string } | null {
  const text = link.trim();
  if (SCHEME.test(text)) return BLOCKED_SCHEME.test(text) ? null : { url: text };
  if (WEB_ADDRESS.test(text)) return { url: `https://${text}` };
  return { note: text.replace(/^\[\[/, '').replace(/\]\]$/, '').split('|')[0] ?? text };
}
