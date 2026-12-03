/**
 * Excaliboard's web version: the plugin's editor (src/editor.tsx), with its system-design figures, in a page of its
 * own. The build (esbuild.config.mjs WEB) bundles it with the plugin's fonts and patches, so it loads nothing from
 * the web either.
 *  - FILES: the page owns no file, so Excalidraw's own Open, Save to and Cmd/Ctrl+S are there (fileActions), which
 *    read and write .excalidraw files in the plain JSON the plugin writes, and its image export.
 *  - KEEP: the drawing in progress is kept in the browser and comes back on the next visit (web/drawing.ts). A change
 *    is kept a moment later, and at once when the page is hidden or closed.
 *  - THEME: the system's light or dark theme, followed as it changes.
 *  - LINKS: web addresses open in a new tab; a note link says where it opens (web/drawing.ts).
 */
import './export-source';
import '../src/styles.css';
import './page.css';
import { mountEditor, serializeAsJSON, type EditorHandle, type Scene } from '../src/editor';
import { sceneFingerprint, type SceneData } from '../src/scene';
import { linkTarget, startingDrawing } from './drawing';
import { keepText, keepView, readKept } from './drawing-store';
import welcome from './welcome.excalidraw';

/** KEEP: how long changes gather before the drawing is kept. */
const KEEP_MS = 1000;

async function start(): Promise<void> {
  const container = document.getElementById('editor');
  if (!container) return;
  const { scene, view } = startingDrawing(await readKept(), welcome as SceneData);
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  const theme = (): 'light' | 'dark' => (dark.matches ? 'dark' : 'light');
  document.body.classList.toggle('theme-dark', dark.matches);

  let latest: Scene | null = null;
  let keptFingerprint: string | null = null;
  let keptView = '';
  let timer = 0;
  // KEEP: the drawing when it changed since it was last kept, and the view when it moved.
  const keep = (): void => {
    window.clearTimeout(timer);
    const current = latest;
    if (!current) return;
    const fingerprint = sceneFingerprint(current.elements, current.files, current.appState);
    if (fingerprint !== keptFingerprint) {
      keptFingerprint = fingerprint;
      void keepText(serializeAsJSON(current.elements, current.appState, current.files, 'local'));
    }
    const viewState = handle.getViewState();
    if (viewState && JSON.stringify(viewState) !== keptView) {
      keptView = JSON.stringify(viewState);
      void keepView(viewState);
    }
  };

  const handle: EditorHandle = mountEditor(container, {
    scene,
    theme: theme(),
    name: 'Drawing',
    autoFocus: true,
    canFocus: () => true,
    viewMode: false,
    viewState: view,
    fileActions: true,
    onChange: (changed) => {
      latest = changed;
      window.clearTimeout(timer);
      timer = window.setTimeout(keep, KEEP_MS);
    },
    onLinkOpen: (link) => {
      const target = linkTarget(link);
      if (target && 'url' in target) window.open(target.url, '_blank', 'noopener,noreferrer');
      else if (target)
        handle.toast(`"${target.note}" is a link to a note, which opens in Excaliboard's plugin for Obsidian.`);
    },
    onWebPicturesLeftOut: () =>
      handle.toast("The web page's pictures were left out: Excaliboard loads nothing from the web."),
  });

  dark.addEventListener('change', () => {
    document.body.classList.toggle('theme-dark', dark.matches);
    handle.setTheme(theme());
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') keep();
  });
  window.addEventListener('pagehide', keep);
}

void start();
