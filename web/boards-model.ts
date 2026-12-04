/**
 * BOARDS (the web version only): the boards and the one open, kept in a BoardStore (web/board-store.ts), for the page
 * (web/app.tsx) to show and its panel (web/boards-ui.tsx) to change. A change notifies the subscribers.
 *  - FIRST: a first visit opens the welcome drawing, as the board "Welcome"; a later visit opens the board last open.
 *  - SAVE: the open board is saved a moment after each change (Keeper, web/drawing.ts), and its edit time moves with
 *    it, so the list keeps the boards most recently edited first. The first report of a board just opened is how it
 *    was saved: opening a board isn't an edit. Before another board opens, the open one is saved, with the changes
 *    reported while it saves: everything that has to wait (reading the next board, storing a new one) is done first,
 *    so that nothing is reported between its last save and the switch. What the browser refuses to store stays in
 *    memory while the page is open (withMemory), so the board still opens, copies and downloads as it was drawn.
 *  - DELETE: the open board's saves already started are done before it is deleted, and none starts after.
 *  - UNSTORED: a board whose drawing the browser refused isn't counted as saved when it opens again (from memory): it
 *    says "Not saved", and its drawing is written again, until the browser takes it.
 *  - UNREADABLE: a board whose drawing this Excalidraw doesn't open as it is stays as it was, in the list, and doesn't
 *    open (opening it empty would overwrite it at the first edit): its menu still downloads it.
 *  - PICTURE: a board's picture is made from its drawing as stored (a drawing the browser refused gets none), once
 *    its changes stop for a moment, and at once when another board opens; and again a moment after the board opens,
 *    since the page may have closed before the last one was made. A picture finished after a newer one was asked for
 *    is dropped, and one that comes out as the board's picture already writes nothing.
 *  - ALWAYS-ONE: deleting the open board opens the most recently edited other one, or a new empty board.
 *  - IMPORT: a .excalidraw file becomes a board of its own, named after the file, if this Excalidraw opens it as it is.
 *  - TABS: the page's tabs share the boards. When the page comes back into view, the list is read again, and the open
 *    board too if another tab saved it since the version this tab shows (its revision, which each save of the
 *    drawing changes), and this tab has nothing unsaved.
 */
import type { Scene, ViewState } from '../src/editor';
import { DEFAULT_TOOLBAR_MODE, isToolbarMode, type ToolbarMode } from '../src/modes';
import { EMPTY_SCENE, parseScene, sceneFingerprint, type SceneData } from '../src/scene';
import { withMemory, type BoardStore } from './board-store';
import { NEW_BOARD_NAME, byRecent, cleanName, copyName, newBoardId, uniqueName, type BoardInfo } from './boards';
import { Keeper, sceneOf } from './drawing';

export type SaveStatus = 'saved' | 'saving' | 'failed';

export interface BoardsState {
  /** Most recently edited first. */
  boards: readonly BoardInfo[];
  /** The open board's id. */
  current: string;
  /** Whether the open board's last change is saved, being saved, or refused by the browser. */
  status: SaveStatus;
  /** Whether the boards outlast the page (false when the browser keeps nothing). */
  lasting: boolean;
  /**
   * The board whose name is being typed; `fresh` for one just made and opened (New board, Make a copy), whose name the
   * page asks for once it shows the board: a name field shown before would go with the editor it was in.
   */
  renaming: { id: string; fresh: boolean } | null;
  /** The boards panel: open, and docked beside the canvas. */
  panelOpen: boolean;
  docked: boolean;
  /** MODES (src/modes.ts): what the toolbar shows, as the user last picked it, kept with the other settings. */
  toolbarMode: ToolbarMode;
}

/** A board to show: its drawing and where it was last looked at (null: fitted into the window). */
export interface OpenBoard {
  info: BoardInfo;
  scene: SceneData;
  view: ViewState | null;
}

export interface BoardsHelpers {
  /** The drawing's text as the page saves it: plain Excalidraw JSON. */
  serialize(scene: Scene): string;
  /** PICTURE: a small picture of the drawing (a PNG data URL), or null for an empty one. */
  picture(scene: Scene): Promise<string | null>;
  /** Tells the user something (Excalidraw's toast). */
  warn(message: string): void;
  now(): number;
}

/** A drawing file to import or download: its file name and its text. */
export interface DrawingFile {
  name: string;
  text: string;
}

export const WELCOME_NAME = 'Welcome';
/** SAVE: how long changes gather before they are saved; PICTURE: how long they stop before a picture is made. */
export const SAVE_MS = 800;
export const PICTURE_MS = 2000;
export const STORAGE_WARNING =
  "This browser isn't keeping your boards (its storage may be full): download the ones you need from the boards panel.";

interface Latest {
  id: string;
  scene: Scene;
  view: ViewState | null;
  fingerprint: string;
}

function emptyScene(): SceneData {
  const scene = sceneOf(EMPTY_SCENE);
  if (!scene) throw new Error('The empty drawing does not open');
  return scene;
}

export class BoardsModel {
  private readonly store: BoardStore;
  private state: BoardsState;
  private readonly listeners = new Set<() => void>();
  private keeper: Keeper | null = null;
  private latest: Latest | null = null;
  /** SAVE: the open board's first report is still to come. */
  private justOpened = false;
  private saveTimer = 0;
  private pictureTimer = 0;
  private pictureDue: (() => void) | null = null;
  /** PICTURE: per board, the drawing (its fingerprint) its picture is of or being made of, and the latest asked for. */
  private readonly pictured = new Map<string, string>();
  private readonly pictureRuns = new Map<string, number>();
  /** TABS: the revision of the open board's drawing this tab shows (opened, or saved here since). */
  private shownRevision = '';
  /** UNSTORED: the boards whose drawing the browser refused, in memory for the page meanwhile. */
  private readonly unstored = new Set<string>();

  constructor(
    store: BoardStore,
    private readonly welcome: SceneData,
    private readonly helpers: BoardsHelpers,
  ) {
    this.store = withMemory(store);
    this.state = {
      boards: [],
      current: '',
      status: 'saved',
      lasting: store.lasting,
      renaming: null,
      panelOpen: false,
      docked: false,
      toolbarMode: DEFAULT_TOOLBAR_MODE,
    };
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly snapshot = (): BoardsState => this.state;

  private update(changes: Partial<BoardsState>): void {
    this.state = { ...this.state, ...changes };
    for (const listener of this.listeners) listener();
  }

  private find(id: string): BoardInfo | undefined {
    return this.state.boards.find((board) => board.id === id);
  }

  /** The open board. */
  get open(): BoardInfo | undefined {
    return this.find(this.state.current);
  }

  private names(): string[] {
    return this.state.boards.map((board) => board.name);
  }

  private replace(info: BoardInfo): void {
    this.update({ boards: this.state.boards.map((board) => (board.id === info.id ? info : board)).sort(byRecent) });
  }

  private newInfo(name: string): BoardInfo {
    const now = this.helpers.now();
    return { id: newBoardId(), name, created: now, updated: now, thumbnail: null, revision: newBoardId() };
  }

  /** Adds a board with its drawing, and warns when the browser didn't store it (it stays, for this page). */
  private async add(info: BoardInfo, text: string, view: ViewState | null = null): Promise<void> {
    const stored = await this.store.put(info.id, { info, text, ...(view ? { view } : {}) });
    if (stored) this.unstored.delete(info.id);
    else {
      this.unstored.add(info.id);
      this.helpers.warn(STORAGE_WARNING);
    }
    this.update({ boards: [info, ...this.state.boards.filter((board) => board.id !== info.id)].sort(byRecent) });
  }

  /** A board's drawing as saved, or null when there is none or it doesn't open (UNREADABLE). */
  private async read(id: string): Promise<{ scene: SceneData; view: ViewState | null } | null> {
    const kept = await this.store.board(id);
    const scene = kept && sceneOf(kept.text);
    return kept && scene ? { scene, view: kept.view } : null;
  }

  /** Makes a board the open one; the board left behind is saved already. */
  private enter(info: BoardInfo, scene: SceneData, view: ViewState | null): OpenBoard {
    const due = this.pictureDue; // PICTURE: the board left behind gets its picture now
    this.pictureDue = null;
    due?.();
    const { id } = info;
    window.clearTimeout(this.saveTimer);
    this.keeper = new Keeper(
      { text: (text) => this.saveText(id, text), view: (moved) => this.store.put(id, { view: moved }) },
      () => this.helpers.warn(STORAGE_WARNING),
    );
    this.latest = null;
    this.justOpened = true;
    this.shownRevision = info.revision;
    this.update({ current: id, status: 'saved', renaming: null });
    void this.store.setSetting('current', id);
    return { info, scene, view };
  }

  /** The first of these boards that opens, or a new empty board. */
  private async enterFirst(boards: readonly BoardInfo[]): Promise<OpenBoard> {
    for (const board of boards) {
      const kept = await this.read(board.id);
      if (kept) return this.enter(board, kept.scene, kept.view);
    }
    const info = this.newInfo(uniqueName(NEW_BOARD_NAME, this.names()));
    await this.add(info, EMPTY_SCENE);
    return this.enter(info, emptyScene(), null);
  }

  /** FIRST: the board a visit starts with. */
  async start(): Promise<OpenBoard> {
    const [boards, last, docked, mode] = await Promise.all([
      this.store.boards(),
      this.store.setting('current'),
      this.store.setting('docked'),
      this.store.setting('toolbarMode'),
    ]);
    this.update({
      boards: [...boards].sort(byRecent),
      docked: docked === true,
      toolbarMode: isToolbarMode(mode) ? mode : DEFAULT_TOOLBAR_MODE,
    });
    if (!boards.length) {
      const info = this.newInfo(WELCOME_NAME);
      await this.add(info, JSON.stringify(this.welcome, null, 2));
      return this.enter(info, this.welcome, null);
    }
    const lastOpen = this.state.boards.filter((board) => board.id === last);
    return this.enterFirst([...lastOpen, ...this.state.boards.filter((board) => board.id !== last)]);
  }

  /** Opens a board, after saving the open one; null (and a warning) when it doesn't open (UNREADABLE). */
  async openBoard(id: string): Promise<OpenBoard | null> {
    const info = this.find(id);
    if (!info) return null;
    const kept = await this.read(id);
    if (!kept) {
      this.helpers.warn(`"${info.name}" doesn't open in this version of Excalidraw: download it from its menu.`);
      return null;
    }
    await this.flush();
    return this.enter(this.find(id) ?? info, kept.scene, kept.view);
  }

  /** SAVE: the editor's report of a change to board `id` (scroll and selection included). */
  changed(id: string, scene: Scene, view: ViewState | null): void {
    const keeper = this.keeper;
    if (id !== this.state.current || !keeper) return; // a late report from a board no longer open
    const fingerprint = sceneFingerprint(scene.elements, scene.files, scene.appState);
    this.latest = { id, scene, view, fingerprint };
    if (this.justOpened) {
      this.justOpened = false;
      if (!this.unstored.has(id)) {
        keeper.settle(fingerprint, view);
        this.schedulePicture(id, scene, fingerprint);
        return;
      }
      // UNSTORED: a drawing the browser refused, opened from memory, is saved again as a change.
    }
    if (!keeper.isKept(fingerprint) && this.state.status !== 'saving') this.update({ status: 'saving' });
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.save(), SAVE_MS);
  }

  /**
   * SAVE: saves the open board's last change now (before another board opens, or the page goes), and again for the
   * changes reported while it saved.
   */
  async flush(): Promise<void> {
    for (;;) {
      window.clearTimeout(this.saveTimer);
      const latest = this.latest;
      await this.save();
      if (this.latest === latest) return; // a switch that follows at once loses nothing
    }
  }

  private async save(): Promise<void> {
    const { latest, keeper } = this;
    if (!latest || !keeper) return;
    await keeper.keep(latest.fingerprint, () => this.helpers.serialize(latest.scene), latest.view);
    const stored = keeper.isKept(latest.fingerprint);
    if (stored && this.pictured.get(latest.id) !== latest.fingerprint)
      this.schedulePicture(latest.id, latest.scene, latest.fingerprint); // PICTURE: of this drawing, as stored
    if (this.keeper !== keeper || this.latest !== latest) return; // newer changes report their own
    this.update({ status: stored ? 'saved' : 'failed' });
  }

  private async saveText(id: string, text: string): Promise<boolean> {
    const info = this.find(id);
    if (!info) return false;
    const updated = this.helpers.now();
    const revision = newBoardId();
    const stored = await this.store.put(id, { info: { ...info, updated, revision }, fields: ['updated', 'revision'], text });
    if (stored) this.unstored.delete(id);
    else this.unstored.add(id);
    const now = this.find(id); // its name may have changed meanwhile
    if (stored && now) {
      this.replace({ ...now, updated, revision });
      if (id === this.state.current) this.shownRevision = revision;
    }
    return stored;
  }

  private schedulePicture(id: string, scene: Scene, fingerprint: string): void {
    this.pictured.set(id, fingerprint);
    // A picture asked for earlier, made or being made, is dropped from now on: this one is newer.
    const run = (this.pictureRuns.get(id) ?? 0) + 1;
    this.pictureRuns.set(id, run);
    window.clearTimeout(this.pictureTimer);
    const due = (): void => {
      window.clearTimeout(this.pictureTimer);
      if (this.pictureDue === due) this.pictureDue = null;
      void this.makePicture(id, scene, run);
    };
    this.pictureDue = due;
    this.pictureTimer = window.setTimeout(due, PICTURE_MS);
  }

  private async makePicture(id: string, scene: Scene, run: number): Promise<void> {
    let thumbnail: string | null;
    try {
      thumbnail = await this.helpers.picture(scene);
    } catch {
      return; // the picture it had stays
    }
    if (this.pictureRuns.get(id) !== run) return; // a newer picture was asked for meanwhile
    const info = this.find(id);
    if (!info || info.thumbnail === thumbnail) return;
    if (await this.store.put(id, { info: { ...info, thumbnail }, fields: ['thumbnail'] })) {
      const now = this.find(id);
      if (now) this.replace({ ...now, thumbnail });
    }
  }

  /** A new empty board, open. */
  async create(): Promise<OpenBoard> {
    const info = this.newInfo(uniqueName(NEW_BOARD_NAME, this.names()));
    await this.add(info, EMPTY_SCENE);
    await this.flush();
    return this.enter(info, emptyScene(), null);
  }

  /** Adds a copy of a board, of the open one as it is now; null when there is nothing to copy. */
  private async copy(source: BoardInfo): Promise<{ info: BoardInfo; text: string; view: ViewState | null } | null> {
    let text: string;
    let view: ViewState | null;
    if (source.id === this.state.current) await this.flush();
    const latest = source.id === this.state.current ? this.latest : null;
    if (latest) {
      text = this.helpers.serialize(latest.scene);
      view = latest.view;
    } else {
      const kept = await this.store.board(source.id);
      if (!kept) return null;
      ({ text, view } = kept);
    }
    const info = { ...this.newInfo(copyName(source.name, this.names())), thumbnail: source.thumbnail };
    await this.add(info, text, view);
    return { info, text, view };
  }

  /** Duplicate: a copy of a board, in the list but not opened, its name ready to type. */
  async duplicate(id: string): Promise<BoardInfo | null> {
    const source = this.find(id);
    const made = source ? await this.copy(source) : null;
    if (!made) return null;
    this.update({ renaming: { id: made.info.id, fresh: false } });
    return made.info;
  }

  /** Make a copy: a copy of the open board, opened. */
  async copyAndOpen(): Promise<OpenBoard | null> {
    const source = this.open;
    const made = source ? await this.copy(source) : null;
    const scene = made && sceneOf(made.text);
    if (!made || !scene) return null;
    await this.flush(); // the changes reported since the copy stay the original's
    return this.enter(made.info, scene, made.view);
  }

  /** Gets a board's name ready to type; `fresh` for a board just made and opened. */
  startRename(id: string, fresh = false): void {
    if (this.find(id)) this.update({ renaming: { id, fresh } });
  }

  cancelRename(): void {
    if (this.state.renaming) this.update({ renaming: null });
  }

  /** Renames a board to the name as typed, cleaned up; an empty name leaves it as it was. */
  async rename(id: string, typed: string): Promise<void> {
    const info = this.find(id);
    const name = cleanName(typed);
    if (this.state.renaming?.id === id) this.update({ renaming: null });
    if (!info || !name || name === info.name) return;
    const renamed = { ...info, name };
    this.replace(renamed);
    if (!(await this.store.put(id, { info: renamed, fields: ['name'] }))) this.helpers.warn(STORAGE_WARNING);
  }

  /** ALWAYS-ONE: deletes a board; when it was the open one, the board to open in its place. */
  async remove(id: string): Promise<OpenBoard | null> {
    const wasOpen = id === this.state.current;
    if (wasOpen) {
      // DELETE: its reports are dropped from now on, and the saves it started are done before it goes.
      window.clearTimeout(this.saveTimer);
      const keeper = this.keeper;
      this.keeper = null;
      this.latest = null;
      await keeper?.idle();
    }
    // From now on, a save or a picture still to come finds no board to write.
    this.unstored.delete(id);
    this.update({
      boards: this.state.boards.filter((board) => board.id !== id),
      renaming: this.state.renaming?.id === id ? null : this.state.renaming,
    });
    if (!(await this.store.remove(id))) this.helpers.warn(STORAGE_WARNING);
    return wasOpen ? this.enterFirst(this.state.boards) : null;
  }

  /**
   * IMPORT: drawing files as new boards, the last one opened; for each file this Excalidraw doesn't open as it is,
   * what to say about it.
   */
  async importDrawings(files: readonly DrawingFile[]): Promise<{ opened: OpenBoard | null; refused: string[] }> {
    const refused: string[] = [];
    let last: { info: BoardInfo; scene: SceneData } | null = null;
    for (const file of files) {
      const blank = !file.text.trim(); // an empty file is a new drawing in the plugin, but nothing to import
      const scene = blank ? null : sceneOf(file.text);
      if (!scene) {
        refused.push(
          !blank && parseScene(file.text).ok
            ? `"${file.name}" has parts this version of Excalidraw doesn't open: open it on excalidraw.com.`
            : `"${file.name}" isn't an Excalidraw drawing.`,
        );
        continue;
      }
      const name = cleanName(file.name.replace(/\.(excalidraw|json)$/i, '')) ?? NEW_BOARD_NAME;
      const info = this.newInfo(uniqueName(name, this.names()));
      await this.add(info, file.text);
      last = { info, scene };
    }
    if (!last) return { opened: null, refused };
    await this.flush();
    return { opened: this.enter(last.info, last.scene, null), refused };
  }

  /** A board's drawing as a file to download: its name and its text, the open board's as it is now. */
  async download(id: string): Promise<DrawingFile | null> {
    const info = this.find(id);
    if (!info) return null;
    if (id === this.state.current) {
      await this.flush();
      if (this.latest) return { name: info.name, text: this.helpers.serialize(this.latest.scene) };
    }
    const kept = await this.store.board(id);
    return kept && { name: info.name, text: kept.text };
  }

  /**
   * TABS: reads the boards again, as another tab may have changed them; returns the open board to show again when
   * another tab saved it since the version this tab shows, and this tab has nothing unsaved. A board deleted in
   * another tab stays here while it is open, and is saved again at its next change.
   */
  async refresh(): Promise<OpenBoard | null> {
    await this.flush();
    const stored = await this.store.boards();
    const open = this.open;
    const storedOpen = stored.find((board) => board.id === this.state.current);
    this.update({ boards: [...stored, ...(open && !storedOpen ? [open] : [])].sort(byRecent) });
    if (!storedOpen || storedOpen.revision === this.shownRevision || this.unsaved()) return null;
    const kept = await this.read(storedOpen.id);
    // A change of this tab's reported meanwhile stands, and is saved at its turn (a selection is no change).
    if (!kept || this.unsaved() || this.state.current !== storedOpen.id) return null;
    return this.enter(storedOpen, kept.scene, kept.view);
  }

  /** Whether the open board has a change this tab hasn't stored. */
  private unsaved(): boolean {
    const { latest, keeper } = this;
    return latest !== null && !keeper?.isKept(latest.fingerprint);
  }

  setPanel(open: boolean): void {
    if (open !== this.state.panelOpen) this.update({ panelOpen: open, ...(open ? {} : { renaming: null }) });
  }

  setDocked(docked: boolean): void {
    this.update({ docked });
    void this.store.setSetting('docked', docked);
  }

  /** MODES: the mode the user picked in the toolbar's menu, for this board and the next. */
  setToolbarMode(mode: ToolbarMode): void {
    if (mode === this.state.toolbarMode) return;
    this.update({ toolbarMode: mode });
    void this.store.setSetting('toolbarMode', mode);
  }
}
