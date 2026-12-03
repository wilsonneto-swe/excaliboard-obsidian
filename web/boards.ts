/**
 * BOARDS (the web version only): what a board is, and the small rules about boards that need no storage or page.
 *  - A board is one drawing with a name, kept in the browser (web/board-store.ts) and saved as it changes
 *    (web/boards-model.ts). The list shows the most recently edited first.
 *  - NAMES: a new board is "Untitled board", a copy "<name> copy", each made unique with a number ("Untitled board 2",
 *    "Plan copy 3"), as file managers do. A name is trimmed, its spaces collapsed, and kept to NAME_LIMIT characters
 *    (UTF-16 code units, as the name field counts them), cut between two whole characters, so that an emoji or an
 *    accented letter is never cut in half; a name made here is kept to it too, its end cut short to leave room for
 *    " copy" and the number, so that it stays unique as the name field takes it.
 */

export interface BoardInfo {
  id: string;
  name: string;
  /** When it was made and last edited, in milliseconds. */
  created: number;
  updated: number;
  /** A small picture of it (a PNG data URL), or null until one is made. */
  thumbnail: string | null;
  /**
   * Changes with each save of its drawing, and only then (not with a new name or picture): how a tab tells that
   * another one saved the drawing, even within the same millisecond.
   */
  revision: string;
}

export const NEW_BOARD_NAME = 'Untitled board';
export const NAME_LIMIT = 80;

/** NAMES: the start of `text` that fits in `limit` code units, cut between two whole characters (graphemes). */
function cut(text: string, limit: number): string {
  if (text.length <= limit) return text;
  let start = '';
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)) {
    if (start.length + segment.length > limit) break;
    start += segment;
  }
  return start;
}

/**
 * NAMES: `name` and `suffix`, cut short to NAME_LIMIT characters at the end of `name`; "Untitled board" stands in for a
 * name of which no whole character fits.
 */
function fitted(name: string, suffix: string): string {
  const start = cut(name, NAME_LIMIT - suffix.length).trimEnd() || cut(NEW_BOARD_NAME, NAME_LIMIT - suffix.length);
  return `${start}${suffix}`;
}

/** NAMES: `name`, or `name 2`, `name 3`... whichever no board has yet, whatever the case; `suffix` goes before the number. */
export function uniqueName(name: string, taken: readonly string[], suffix = ''): string {
  const names = new Set(taken.map((other) => other.toLowerCase()));
  for (let n = 1; ; n++) {
    const candidate = fitted(name, n === 1 ? suffix : `${suffix} ${n}`);
    if (!names.has(candidate.toLowerCase())) return candidate;
  }
}

/** NAMES: the name of a copy: "Plan copy", then "Plan copy 2", and a copy of "Plan copy" is "Plan copy 2" too. */
export function copyName(name: string, taken: readonly string[]): string {
  return uniqueName(name.replace(/ copy( \d+)?$/, ''), taken, ' copy');
}

/** NAMES: a name as typed, cleaned up, or null when nothing is left of it. */
export function cleanName(typed: string): string | null {
  const name = cut(typed.replace(/\s+/g, ' ').trim(), NAME_LIMIT).trim();
  return name || null;
}

/** The boards whose name holds `query`, whatever the case; all of them for an empty query. */
export function findBoards(boards: readonly BoardInfo[], query: string): readonly BoardInfo[] {
  const wanted = query.trim().toLowerCase();
  return wanted ? boards.filter((board) => board.name.toLowerCase().includes(wanted)) : boards;
}

/** Most recently edited first. */
export const byRecent = (a: BoardInfo, b: BoardInfo): number => b.updated - a.updated || a.name.localeCompare(b.name);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** When a board was last edited, as the list says it: "Edited just now", "Edited 5 min ago", "Edited 12 Mar". */
export function editedWhen(updated: number, now: number): string {
  const ago = Math.max(0, now - updated);
  if (ago < MINUTE) return 'Edited just now';
  if (ago < HOUR) return `Edited ${Math.floor(ago / MINUTE)} min ago`;
  const [then, today] = [new Date(updated), new Date(now)];
  const sameDay = then.toDateString() === today.toDateString();
  if (sameDay) return `Edited ${Math.floor(ago / HOUR)} h ago`;
  // The day before today on the calendar: 24 hours before can be two days before, across a clock change.
  const yesterday =
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1).toDateString() === then.toDateString();
  if (yesterday) return 'Edited yesterday';
  const sameYear = then.getFullYear() === today.getFullYear();
  const date = then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
  return `Edited ${date}`;
}

/** A new board's id: 21 random letters, digits, _ and -, as Excalidraw's ids are. */
export function newBoardId(random: () => number = Math.random): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  return Array.from({ length: 21 }, () => chars[Math.floor(random() * chars.length)]).join('');
}
