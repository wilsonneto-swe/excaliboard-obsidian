/**
 * Excaliboard's web version: the plugin's editor (src/editor.tsx), with its system-design figures, in a page of its
 * own, with boards. The build (esbuild.config.mjs WEB) bundles it with the plugin's fonts and patches, so it loads
 * nothing from the web either.
 *  - BOARDS: as many drawings as you like, kept in this browser and saved as you draw (web/boards-model.ts,
 *    web/board-store.ts), with a panel to open, add, copy, rename, download and delete them (web/boards-ui.tsx). A
 *    board opens in an editor of its own, so nothing of the last one (its undo history, its selection) carries over;
 *    a docked panel stays open. A report from an editor no longer shown is dropped, so it can't reach another board.
 *    The boards' actions run one at a time, in the order they were asked for.
 *  - FILES: the page owns no file, so Excalidraw's own Open, Save to and Cmd/Ctrl+S are there (fileActions); Open
 *    replaces the open board's drawing, as on excalidraw.com, and the panel imports files as boards of their own.
 *  - KEEP: a change is saved a moment later, and at once when the page is hidden or closed. When the page comes back,
 *    the boards are read again: another tab may have changed them.
 *  - THEME: the system's light or dark theme, followed as it changes.
 *  - LINKS: web addresses open in a new tab; a note link says where it opens (web/drawing.ts).
 */
import './export-source';
import '../src/styles.css';
import './page.css';
import { exportToBlob as untypedExportToBlob } from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { AppState, BinaryFiles } from '@excalidraw/excalidraw/types';
import { mountEditor, serializeAsJSON, type EditorHandle, type Scene, type Theme } from '../src/editor';
import type { SceneData } from '../src/scene';
import { memoryStore, openBrowserStore } from './board-store';
import { BoardsModel, type OpenBoard } from './boards-model';
import { BOARDS_SIDEBAR, BoardsUI, type BoardActions } from './boards-ui';
import { linkTarget } from './drawing';
import welcome from './welcome.excalidraw';

/** PICTURE: a board's picture is at most this many pixels wide or high. */
const PICTURE_SIZE = 240;
/** BOARDS: the narrowest window a docked panel stays docked in (Excalidraw's MQ_RIGHT_SIDEBAR_MIN_WIDTH). */
const DOCKED_MIN_WIDTH = 1229;

/**
 * Excalidraw's exportToBlob, typed as its declaration (dist/types/utils/export.d.ts) types it: 0.18.1 declares it in a
 * module its package doesn't resolve (@excalidraw/utils/export).
 */
const exportToBlob = untypedExportToBlob as unknown as (opts: {
  elements: readonly ExcalidrawElement[];
  appState?: Partial<AppState>;
  files: BinaryFiles | null;
  maxWidthOrHeight?: number;
  exportPadding?: number;
  mimeType?: string;
}) => Promise<Blob>;

/** A board's picture: its drawing as a small PNG data URL, or null when it is empty. */
async function picture(scene: Scene): Promise<string | null> {
  const elements = scene.elements.filter((element) => !element.isDeleted);
  if (!elements.length) return null;
  const blob = await exportToBlob({
    elements,
    files: scene.files,
    appState: {
      exportBackground: true,
      exportWithDarkMode: false,
      viewBackgroundColor: scene.appState.viewBackgroundColor,
    },
    maxWidthOrHeight: PICTURE_SIZE,
    exportPadding: 12,
    mimeType: 'image/png',
  });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => reject(reader.error ?? new Error('The picture was not read'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Downloads a drawing as `<name>.excalidraw`, its name made safe for a file name, through the page's download link
 * (index.html). Obsidian's community scanner lints this repository's web version as a plugin's code, and asks code
 * that makes an element for Obsidian's createEl, which a page outside Obsidian doesn't have.
 */
function downloadFile(doc: Document, name: string, text: string): void {
  const link = doc.querySelector<HTMLAnchorElement>('a#download');
  if (!link) return;
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  link.href = url;
  link.download = `${name.replace(/[\\/:*?"<>|]/g, '-')}.excalidraw`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

class WebApp {
  private handle: EditorHandle | null = null;
  /** Which editor is shown: a report from an earlier one is dropped. */
  private shown = 0;
  /** BOARDS: the actions in progress, one after another. */
  private busy: Promise<void> = Promise.resolve();
  /**
   * TOASTS: what to tell once the editor shown can (it has reported), and once the action in progress is done: an
   * action that ends showing another board would take a toast away with the editor it was in.
   */
  private toasts: string[] = [];
  private ready = false;
  private acting = false;
  private readonly dark = window.matchMedia('(prefers-color-scheme: dark)');

  constructor(
    private readonly container: HTMLElement,
    private readonly model: BoardsModel,
  ) {
    // The page's document, as the editor's container has it (the scanner asks plugins for each window's document).
    const doc = container.ownerDocument;
    this.dark.addEventListener('change', () => {
      doc.body.classList.toggle('theme-dark', this.dark.matches);
      this.handle?.setTheme(this.theme());
    });
    doc.body.classList.toggle('theme-dark', this.dark.matches);
    doc.addEventListener('visibilitychange', () => {
      if (doc.visibilityState === 'hidden') void this.model.flush();
      else this.refresh();
    });
    window.addEventListener('focus', () => this.refresh());
    window.addEventListener('pagehide', () => void this.model.flush());
    this.model.subscribe(() => this.followName());
  }

  private theme(): Theme {
    return this.dark.matches ? 'dark' : 'light';
  }

  /** Whether the panel stays open beside the canvas: docked, in a window wide enough to dock it. */
  dockedPanel(): boolean {
    return this.model.snapshot().docked && window.innerWidth > DOCKED_MIN_WIDTH;
  }

  /**
   * Shows a board in a new editor, which takes the keyboard; `panel` shows the boards panel open with it, and `naming`
   * shows it with the board's name ready to type (a board just made), in the new editor's panel.
   */
  show(board: OpenBoard, panel: boolean, naming = false): void {
    const shown = ++this.shown;
    this.ready = false;
    this.handle?.unmount();
    const id = board.info.id;
    const handle: EditorHandle = mountEditor(this.container, {
      scene: board.scene,
      theme: this.theme(),
      name: board.info.name,
      autoFocus: !naming,
      canFocus: () => true,
      viewMode: false,
      viewState: board.view,
      fileActions: true,
      toolbarMode: this.model.snapshot().toolbarMode,
      onToolbarModeChange: (mode) => this.model.setToolbarMode(mode),
      ...(panel || naming ? { openSidebar: BOARDS_SIDEBAR } : {}),
      children: <BoardsUI model={this.model} actions={this.actions} />,
      onChange: (scene) => {
        if (shown !== this.shown) return;
        this.model.changed(id, scene, handle.getViewState());
        if (this.ready) return;
        this.ready = true;
        this.showToasts();
      },
      onLinkOpen: (link) => this.openLink(link),
      onWebPicturesLeftOut: () =>
        this.toast("The web page's pictures were left out: Excaliboard loads nothing from the web."),
    });
    this.handle = handle;
    this.model.setPanel(panel || naming);
    if (naming) this.model.startRename(id, true);
    this.followName();
  }

  /** The page's title and the drawing's export name follow the open board's name. */
  private followName(): void {
    const name = this.model.open?.name;
    const title = name ? `${name} – Excaliboard` : 'Excaliboard';
    const doc = this.container.ownerDocument;
    if (doc.title === title) return;
    doc.title = title;
    if (name) this.handle?.setName(name);
  }

  toast(message: string): void {
    this.toasts.push(message);
    this.showToasts();
  }

  private showToasts(): void {
    if (!this.ready || this.acting || !this.handle || !this.toasts.length) return;
    this.handle.toast(this.toasts.join(' '));
    this.toasts = [];
  }

  /** BOARDS: runs an action once those asked for before it are done. */
  private run(action: () => Promise<unknown>): void {
    this.busy = this.busy.then(async () => {
      this.acting = true;
      try {
        await action();
      } catch (error) {
        console.error(error);
        this.toasts.push("That didn't work. Try again?");
      } finally {
        this.acting = false;
        this.showToasts();
      }
    });
  }

  /** FIRST: shows the board a visit starts with, before any other action (a refresh at the page's first focus). */
  begin(): void {
    this.run(async () => {
      const first = await this.model.start();
      this.show(first, this.dockedPanel());
    });
  }

  private refresh(): void {
    this.run(async () => {
      const board = await this.model.refresh();
      if (board) this.show(board, this.model.snapshot().panelOpen);
    });
  }

  readonly actions: BoardActions = {
    open: (id) =>
      this.run(async () => {
        if (id === this.model.snapshot().current) {
          if (!this.dockedPanel()) this.handle?.toggleSidebar(BOARDS_SIDEBAR, false);
          this.handle?.focus();
          return;
        }
        const board = await this.model.openBoard(id);
        if (board) this.show(board, this.dockedPanel());
      }),
    create: () => this.run(async () => this.show(await this.model.create(), true, true)),
    copyAndOpen: () =>
      this.run(async () => {
        const board = await this.model.copyAndOpen();
        if (board) this.show(board, true, true);
      }),
    duplicate: (id) => this.run(() => this.model.duplicate(id)),
    startRename: (id) => this.model.startRename(id),
    rename: (id, name) => this.run(() => this.model.rename(id, name)),
    cancelRename: () => this.model.cancelRename(),
    remove: (id) =>
      this.run(async () => {
        const next = await this.model.remove(id);
        if (next) this.show(next, true);
      }),
    download: (id) =>
      this.run(async () => {
        const file = await this.model.download(id);
        if (file) downloadFile(this.container.ownerDocument, file.name, file.text);
      }),
    importFiles: (files) =>
      this.run(async () => {
        const read = await Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() })));
        const { opened, refused } = await this.model.importDrawings(read);
        if (opened) this.show(opened, this.dockedPanel());
        if (refused.length) this.toast(refused.join(' '));
      }),
    togglePanel: (open) => this.handle?.toggleSidebar(BOARDS_SIDEBAR, open),
    backToDrawing: () => {
      if (!this.dockedPanel()) this.handle?.toggleSidebar(BOARDS_SIDEBAR, false);
      this.handle?.focus();
    },
  };

  private openLink(link: string): void {
    const target = linkTarget(link);
    if (target && 'url' in target) window.open(target.url, '_blank', 'noopener,noreferrer');
    else if (target) this.toast(`"${target.note}" is a link to a note, which opens in Excaliboard's plugin for Obsidian.`);
  }
}

async function start(): Promise<void> {
  const container = document.getElementById('editor');
  if (!container) return;
  const opened = await openBrowserStore();
  const store = opened === null || opened === 'blocked' ? memoryStore() : opened;
  let app: WebApp | null = null;
  const model = new BoardsModel(store, welcome as SceneData, {
    serialize: (scene) => serializeAsJSON(scene.elements, scene.appState, scene.files, 'local'),
    picture,
    warn: (message) => app?.toast(message),
    now: () => Date.now(),
  });
  app = new WebApp(container, model);
  if (opened === 'blocked')
    app.toast(
      'Excaliboard is open in another tab, in an older version: close it and reload this page to see your boards. Until then, nothing drawn here is kept.',
    );
  else if (!store.lasting)
    app.toast("This browser keeps nothing for this page (a private window?): download the boards you need before closing it.");
  app.begin();
}

void start();
